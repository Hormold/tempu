import AppKit

let root = URL(fileURLWithPath: "build/Relay.iconset")
try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
for s in [16, 32, 128, 256, 512] {
  for k in 1...2 {
    let n = CGFloat(s * k)
    let bitmap = NSBitmapImageRep(
      bitmapDataPlanes: nil, pixelsWide: Int(n), pixelsHigh: Int(n), bitsPerSample: 8,
      samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
      bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
    let ctx = NSGraphicsContext.current!.cgContext
    ctx.scaleBy(x: n / 100, y: n / 100)
    let box = NSBezierPath(
      roundedRect: NSRect(x: 5, y: 5, width: 90, height: 90), xRadius: 21, yRadius: 21)
    NSGradient(
      starting: NSColor(srgbRed: 0.2, green: 0.18, blue: 0.29, alpha: 1),
      ending: NSColor(srgbRed: 0.045, green: 0.045, blue: 0.07, alpha: 1))!.draw(
        in: box, angle: -90)
    for (i, h) in [17, 39, 60, 32, 47, 24].enumerated() {
      let height = CGFloat(h)
      NSColor(
        srgbRed: 0.62 + CGFloat(i) * 0.05, green: 0.53 + CGFloat(i) * 0.065, blue: 1, alpha: 1
      ).setFill()
      NSBezierPath(
        roundedRect: NSRect(x: 19 + CGFloat(i) * 11, y: 50 - height / 2, width: 7, height: height),
        xRadius: 3.5, yRadius: 3.5
      ).fill()
    }
    try bitmap.representation(using: .png, properties: [:])!.write(
      to: root.appendingPathComponent("icon_\(s)x\(s)" + (k == 2 ? "@2x" : "") + ".png"))
  }
}
