package com.boardly.setup

import android.content.Context
import android.util.Base64
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.DataInputStream
import java.io.File
import java.io.FileInputStream
import java.io.OutputStream
import java.math.BigInteger
import java.net.InetSocketAddress
import java.net.Socket
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.PrivateKey
import java.security.interfaces.RSAPublicKey
import java.security.spec.PKCS8EncodedKeySpec
import java.security.spec.X509EncodedKeySpec
import javax.crypto.Cipher

/**
 * Pure-Kotlin ADB-over-TCP client (no native adb binary required).
 *
 * Implements the standard ADB wire protocol:
 *  - CNXN / AUTH with a persistent RSA-2048 keypair stored in app-private filesDir
 *  - shell:<cmd> execution
 *  - sync: SEND file upload for pushing boardly-player.apk directly from an Android phone to a TV
 */
class AdbClient(private val host: String, private val port: Int, private val keys: AdbKeys) : Closeable {

    enum class ConnectState { READY, ALLOW, OFF }

    private var socket: Socket? = null
    private var input: DataInputStream? = null
    private var output: OutputStream? = null
    private var maxPayload = 256 * 1024
    private var nextLocalId = 1

    fun connect(timeoutMs: Int = 8_000): ConnectState {
        return try {
            val s = Socket()
            s.connect(InetSocketAddress(host, port), timeoutMs)
            s.soTimeout = 15_000
            socket = s
            input = DataInputStream(s.getInputStream())
            output = s.getOutputStream()

            sendPacket(CMD_CNXN, 0x01000000, maxPayload, "host::features=cmd\u0000".toByteArray(Charsets.UTF_8))

            var sentPubKey = false
            while (true) {
                val pkt = readPacket()
                when (pkt.cmd) {
                    CMD_CNXN -> {
                        if (pkt.arg1 in 4096..(1024 * 1024)) maxPayload = pkt.arg1
                        return ConnectState.READY
                    }
                    CMD_AUTH -> {
                        if (pkt.arg0 != AUTH_TOKEN) return ConnectState.OFF
                        if (!sentPubKey) {
                            // First try signing the challenge with our saved RSA private key
                            val sig = keys.signToken(pkt.data)
                            sendPacket(CMD_AUTH, AUTH_SIGNATURE, 0, sig)
                            sentPubKey = true
                            // Wait briefly for CNXN; if the TV doesn't know us yet it sends another AUTH_TOKEN
                            val next = readPacket()
                            if (next.cmd == CMD_CNXN) {
                                if (next.arg1 in 4096..(1024 * 1024)) maxPayload = next.arg1
                                return ConnectState.READY
                            }
                            if (next.cmd == CMD_AUTH && next.arg0 == AUTH_TOKEN) {
                                // Send our public key so the TV displays "Allow USB debugging?"
                                sendPacket(CMD_AUTH, AUTH_RSAPUBLICKEY, 0, keys.adbPublicKeyBytes())
                                // Give the user up to 3 seconds if they already clicked Allow, else report ALLOW
                                s.soTimeout = 3_000
                                return try {
                                    val after = readPacket()
                                    s.soTimeout = 15_000
                                    if (after.cmd == CMD_CNXN) ConnectState.READY else ConnectState.ALLOW
                                } catch (_: Exception) {
                                    ConnectState.ALLOW
                                }
                            }
                            return ConnectState.OFF
                        } else {
                            return ConnectState.ALLOW
                        }
                    }
                    else -> return ConnectState.OFF
                }
            }
        } catch (_: Exception) {
            close()
            ConnectState.OFF
        }
    }

    fun shell(command: String, timeoutMs: Int = 30_000): String {
        socket?.soTimeout = timeoutMs
        val localId = nextLocalId++
        sendPacket(CMD_OPEN, localId, 0, "shell:$command\u0000".toByteArray(Charsets.UTF_8))

        var remoteId = 0
        val out = ByteArrayOutputStream()
        while (true) {
            val pkt = readPacket()
            when (pkt.cmd) {
                CMD_OKAY -> if (pkt.arg1 == localId) remoteId = pkt.arg0
                CMD_WRTE -> {
                    if (pkt.arg1 == localId) {
                        if (remoteId == 0) remoteId = pkt.arg0
                        out.write(pkt.data)
                        sendPacket(CMD_OKAY, localId, remoteId, ByteArray(0))
                    }
                }
                CMD_CLSE -> {
                    if (pkt.arg1 == localId) {
                        if (remoteId != 0) sendPacket(CMD_CLSE, localId, remoteId, ByteArray(0))
                        break
                    }
                }
            }
        }
        return out.toString("UTF-8")
    }

    fun pushFile(file: File, remotePath: String, onProgress: (Int) -> Unit = {}) {
        socket?.soTimeout = 60_000
        val localId = nextLocalId++
        sendPacket(CMD_OPEN, localId, 0, "sync:\u0000".toByteArray(Charsets.UTF_8))

        var remoteId = 0
        while (remoteId == 0) {
            val pkt = readPacket()
            if (pkt.cmd == CMD_OKAY && pkt.arg1 == localId) remoteId = pkt.arg0
            else if (pkt.cmd == CMD_CLSE) throw IllegalStateException("TV refused sync stream")
        }

        val spec = "$remotePath,0644".toByteArray(Charsets.UTF_8)
        syncWrite(localId, remoteId, syncHeader("SEND", spec.size) + spec)

        val total = file.length().coerceAtLeast(1L)
        var sent = 0L
        val chunkSize = minOf(64 * 1024, (maxPayload - 16).coerceAtLeast(4096))
        val buf = ByteArray(chunkSize)
        FileInputStream(file).use { fis ->
            while (true) {
                val n = fis.read(buf)
                if (n <= 0) break
                val payload = ByteArray(8 + n)
                System.arraycopy(syncHeader("DATA", n), 0, payload, 0, 8)
                System.arraycopy(buf, 0, payload, 8, n)
                syncWrite(localId, remoteId, payload)
                sent += n
                onProgress(((sent * 100) / total).toInt().coerceIn(0, 100))
            }
        }

        val mtime = (file.lastModified() / 1000L).toInt()
        syncWrite(localId, remoteId, syncHeader("DONE", mtime))

        // Wait for OKAY or FAIL from sync service
        val resp = ByteArrayOutputStream()
        while (resp.size() < 8) {
            val pkt = readPacket()
            if (pkt.cmd == CMD_WRTE && pkt.arg1 == localId) {
                resp.write(pkt.data)
                sendPacket(CMD_OKAY, localId, remoteId, ByteArray(0))
            } else if (pkt.cmd == CMD_CLSE) break
        }
        sendPacket(CMD_CLSE, localId, remoteId, ByteArray(0))
        val status = String(resp.toByteArray().take(4).toByteArray(), Charsets.US_ASCII)
        if (status != "OKAY") throw IllegalStateException("APK transfer failed ($status)")
    }

    private fun syncWrite(localId: Int, remoteId: Int, bytes: ByteArray) {
        var offset = 0
        while (offset < bytes.size) {
            val len = minOf(maxPayload, bytes.size - offset)
            val slice = bytes.copyOfRange(offset, offset + len)
            sendPacket(CMD_WRTE, localId, remoteId, slice)
            while (true) {
                val pkt = readPacket()
                if (pkt.cmd == CMD_OKAY && pkt.arg1 == localId) break
                if (pkt.cmd == CMD_CLSE) throw IllegalStateException("TV closed sync stream")
            }
            offset += len
        }
    }

    private fun syncHeader(id: String, arg: Int): ByteArray {
        val bb = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN)
        bb.put(id.toByteArray(Charsets.US_ASCII), 0, 4)
        bb.putInt(arg)
        return bb.array()
    }

    private data class Packet(val cmd: Int, val arg0: Int, val arg1: Int, val data: ByteArray)

    private fun sendPacket(cmd: Int, arg0: Int, arg1: Int, data: ByteArray) {
        var crc = 0
        for (b in data) crc += (b.toInt() and 0xFF)
        val hdr = ByteBuffer.allocate(24).order(ByteOrder.LITTLE_ENDIAN)
            .putInt(cmd)
            .putInt(arg0)
            .putInt(arg1)
            .putInt(data.size)
            .putInt(crc)
            .putInt(cmd xor -1)
            .array()
        val out = output ?: throw IllegalStateException("Not connected")
        out.write(hdr)
        if (data.isNotEmpty()) out.write(data)
        out.flush()
    }

    private fun readPacket(): Packet {
        val inp = input ?: throw IllegalStateException("Not connected")
        val hdr = ByteArray(24)
        inp.readFully(hdr)
        val bb = ByteBuffer.wrap(hdr).order(ByteOrder.LITTLE_ENDIAN)
        val cmd = bb.int
        val arg0 = bb.int
        val arg1 = bb.int
        val len = bb.int
        bb.int // crc
        bb.int // magic
        val data = if (len > 0) ByteArray(len).also { inp.readFully(it) } else ByteArray(0)
        return Packet(cmd, arg0, arg1, data)
    }

    override fun close() {
        try { socket?.close() } catch (_: Exception) {}
        socket = null
        input = null
        output = null
    }

    companion object {
        private const val CMD_CNXN = 0x4e584e43 // "CNXN"
        private const val CMD_AUTH = 0x48545541 // "AUTH"
        private const val CMD_OPEN = 0x4e45504f // "OPEN"
        private const val CMD_OKAY = 0x59414b4f // "OKAY"
        private const val CMD_CLSE = 0x45534c43 // "CLSE"
        private const val CMD_WRTE = 0x45545257 // "WRTE"

        private const val AUTH_TOKEN = 1
        private const val AUTH_SIGNATURE = 2
        private const val AUTH_RSAPUBLICKEY = 3
    }
}

/**
 * Persistent RSA-2048 keypair formatted in Android ADB's custom RSAPublicKey Montgomery struct.
 */
class AdbKeys(context: Context) {
    private val keyPair: KeyPair

    init {
        val privFile = File(context.filesDir, "adbkey.pk8")
        val pubFile = File(context.filesDir, "adbkey.pub.der")
        keyPair = if (privFile.exists() && pubFile.exists()) {
            val kf = KeyFactory.getInstance("RSA")
            val priv = kf.generatePrivate(PKCS8EncodedKeySpec(privFile.readBytes()))
            val pub = kf.generatePublic(X509EncodedKeySpec(pubFile.readBytes()))
            KeyPair(pub, priv)
        } else {
            val gen = KeyPairGenerator.getInstance("RSA")
            gen.initialize(2048)
            val kp = gen.generateKeyPair()
            privFile.writeBytes(kp.private.encoded)
            pubFile.writeBytes(kp.public.encoded)
            kp
        }
    }

    /** ADB signs the raw 20-byte SHA-1 token using PKCS#1 v1.5 RSA with the SHA-1 DigestInfo prefix. */
    fun signToken(token: ByteArray): ByteArray {
        val digestInfo = byteArrayOf(
            0x30, 0x21, 0x30, 0x09, 0x06, 0x05, 0x2b, 0x0e,
            0x03, 0x02, 0x1a, 0x05, 0x00, 0x04, 0x14,
        )
        val payload = ByteArray(digestInfo.size + token.size)
        System.arraycopy(digestInfo, 0, payload, 0, digestInfo.size)
        System.arraycopy(token, 0, payload, digestInfo.size, token.size)
        val cipher = Cipher.getInstance("RSA/ECB/PKCS1Padding")
        cipher.init(Cipher.ENCRYPT_MODE, keyPair.private as PrivateKey)
        return cipher.doFinal(payload)
    }

    /** Encodes the 2048-bit RSA public key in ADB's 524-byte little-endian struct + base64 + label. */
    fun adbPublicKeyBytes(): ByteArray {
        val pub = keyPair.public as RSAPublicKey
        val words = 64 // 2048 / 32
        val r32 = BigInteger.ONE.shiftLeft(32)
        val n = pub.modulus
        val r = BigInteger.ONE.shiftLeft(2048)
        val rr = r.multiply(r).mod(n)
        val n0inv = r32.subtract(n.mod(r32).modInverse(r32)).toInt()

        val bb = ByteBuffer.allocate(524).order(ByteOrder.LITTLE_ENDIAN)
        bb.putInt(words)
        bb.putInt(n0inv)
        var tmpN = n
        for (i in 0 until words) {
            bb.putInt(tmpN.and(BigInteger.valueOf(0xFFFFFFFFL)).toInt())
            tmpN = tmpN.shiftRight(32)
        }
        var tmpRR = rr
        for (i in 0 until words) {
            bb.putInt(tmpRR.and(BigInteger.valueOf(0xFFFFFFFFL)).toInt())
            tmpRR = tmpRR.shiftRight(32)
        }
        bb.putInt(pub.publicExponent.toInt())
        val b64 = Base64.encodeToString(bb.array(), Base64.NO_WRAP)
        return "$b64 boardly@phone\u0000".toByteArray(Charsets.UTF_8)
    }
}
