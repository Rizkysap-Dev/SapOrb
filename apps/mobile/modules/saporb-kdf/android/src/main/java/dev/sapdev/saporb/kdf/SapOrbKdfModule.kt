package dev.sapdev.saporb.kdf

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

class SapOrbKdfModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SapOrbKdf")

    AsyncFunction("pbkdf2Sha256") { passwordHex: String, saltHex: String, iterations: Int ->
      val password = decodeHex(passwordHex)
      val salt = decodeHex(saltHex)
      if (password.isEmpty() || salt.isEmpty() || iterations <= 0 || iterations > 10_000_000) {
        throw CodedException("Invalid key derivation input")
      }
      try {
        encodeHex(derive(password, salt, iterations))
      } finally {
        password.fill(0)
      }
    }
  }

  /** PBKDF2-HMAC-SHA256 for a single 32-byte block, available on every supported Android version. */
  private fun derive(password: ByteArray, salt: ByteArray, iterations: Int): ByteArray {
    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(password, "HmacSHA256"))
    mac.update(salt)
    val block = mac.doFinal(byteArrayOf(0, 0, 0, 1))
    val result = block.copyOf()
    for (round in 1 until iterations) {
      mac.update(block)
      mac.doFinal(block, 0)
      for (i in result.indices) {
        result[i] = (result[i].toInt() xor block[i].toInt()).toByte()
      }
    }
    block.fill(0)
    return result
  }

  private fun decodeHex(hex: String): ByteArray {
    if (hex.length % 2 != 0) throw CodedException("Invalid key derivation input")
    return ByteArray(hex.length / 2) { i ->
      ((nibble(hex[i * 2]) shl 4) or nibble(hex[i * 2 + 1])).toByte()
    }
  }

  private fun nibble(char: Char): Int = when (char) {
    in '0'..'9' -> char - '0'
    in 'a'..'f' -> char - 'a' + 10
    else -> throw CodedException("Invalid key derivation input")
  }

  private fun encodeHex(bytes: ByteArray): String {
    val digits = "0123456789abcdef"
    val out = StringBuilder(bytes.size * 2)
    for (byte in bytes) {
      val value = byte.toInt() and 0xff
      out.append(digits[value shr 4]).append(digits[value and 0x0f])
    }
    return out.toString()
  }
}
