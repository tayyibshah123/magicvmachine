// swift-tools-version: 5.9
// Standalone Linux disk checks only. The application uses the system CryptoKit.
import PackageDescription

let package = Package(
    name: "SaveBridgeChecks",
    dependencies: [
        .package(url: "https://github.com/apple/swift-crypto.git", exact: "5.4.0")
    ],
    targets: [
        .executableTarget(
            name: "SaveBridgeChecks",
            dependencies: [.product(name: "Crypto", package: "swift-crypto")],
            path: ".",
            sources: ["SaveBridge.swift"],
            swiftSettings: [.define("SAVE_BRIDGE_TEST")]
        )
    ]
)
