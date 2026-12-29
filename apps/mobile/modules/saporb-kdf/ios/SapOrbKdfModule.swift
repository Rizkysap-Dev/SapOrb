import CommonCrypto
import ExpoModulesCore

public class SapOrbKdfModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SapOrbKdf")

    AsyncFunction("pbkdf2Sha256") { (passwordHex: String, saltHex: String, iterations: Int) throws -> String in
      guard var password = Self.decodeHex(passwordHex), let salt = Self.decodeHex(saltHex),
        !salt.isEmpty, iterations > 0, iterations <= 10_000_000
      else {
        throw Exception(name: "InvalidKdfInput", description: "Invalid key derivation input")
      }
      defer { password.resetBytes(in: 0..<password.count) }

      var derived = Data(count: 32)
      let status = derived.withUnsafeMutableBytes { out in
        password.withUnsafeBytes { pass in
          salt.withUnsafeBytes { saltBytes in
            CCKeyDerivationPBKDF(
              CCPBKDFAlgorithm(kCCPBKDF2),
              pass.baseAddress?.assumingMemoryBound(to: CChar.self),
              pass.count,
              saltBytes.baseAddress?.assumingMemoryBound(to: UInt8.self),
              saltBytes.count,
              CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),
              UInt32(iterations),
              out.baseAddress?.assumingMemoryBound(to: UInt8.self),
              32
            )
          }
        }
      }
      guard status == kCCSuccess else {
        throw Exception(name: "KdfFailed", description: "Key derivation failed")
      }
      return derived.map { String(format: "%02x", $0) }.joined()
    }
  }

  private static func decodeHex(_ hex: String) -> Data? {
    let chars = Array(hex.utf8)
    guard chars.count % 2 == 0 else { return nil }
    var data = Data(capacity: chars.count / 2)
    var index = 0
    while index < chars.count {
      guard let high = nibble(chars[index]), let low = nibble(chars[index + 1]) else { return nil }
      data.append(high << 4 | low)
      index += 2
    }
    return data
  }

  private static func nibble(_ char: UInt8) -> UInt8? {
    switch char {
    case 48...57: return char - 48
    case 97...102: return char - 87
    default: return nil
    }
  }
}
