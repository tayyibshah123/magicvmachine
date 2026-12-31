// Runs only on the Mac host, after the recording has been finalised.
import AVFoundation
import AppKit

let input = URL(fileURLWithPath: CommandLine.arguments[1])
let folder = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
let asset = AVURLAsset(url: input)
let generator = AVAssetImageGenerator(asset: asset)
generator.appliesPreferredTrackTransform = true
generator.requestedTimeToleranceBefore = CMTime(seconds: 1, preferredTimescale: 600)
generator.requestedTimeToleranceAfter = .zero
let duration = try await asset.load(.duration).seconds
guard duration.isFinite && duration > 1 else { fatalError("No readable launch video") }
print("Recorded seconds", duration)
for index in 1...4 {
    let time = CMTime(seconds: duration * Double(index) * 0.24, preferredTimescale: 600)
    do {
        let sample = try await generator.image(at: time)
        let frame = NSBitmapImageRep(cgImage: sample.image)
        guard let png = frame.representation(using: .png, properties: [:]) else { continue }
        try png.write(to: folder.appendingPathComponent("movie-\(index).png"))
        print("Movie sample", index, sample.actualTime.seconds)
    } catch {
        print("Cannot read movie sample", index, error)
    }
}
