import AppKit

let output = CommandLine.arguments[1]
try FileManager.default.createDirectory(atPath: output, withIntermediateDirectories: true)
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = size * scale
        let image = NSImage(size: NSSize(width: pixels, height: pixels))
        image.lockFocus()
        NSColor(calibratedWhite: 0.09, alpha: 1).setFill()
        NSBezierPath(roundedRect: NSRect(x: 0, y: 0, width: pixels, height: pixels),
                     xRadius: CGFloat(pixels) * 0.22, yRadius: CGFloat(pixels) * 0.22).fill()
        NSColor(calibratedRed: 0.90, green: 0.91, blue: 0.91, alpha: 1).setStroke()
        let line = NSBezierPath()
        line.lineWidth = max(1.5, CGFloat(pixels) * 0.055)
        let low = CGFloat(pixels) * 0.27, high = CGFloat(pixels) * 0.73
        let mid = CGFloat(pixels) * 0.5, short = CGFloat(pixels) * 0.12
        for (x, y, dx, dy) in [(low, low, short, short), (high, low, -short, short),
                              (low, high, short, -short), (high, high, -short, -short)] {
            line.move(to: NSPoint(x: x + dx, y: y)); line.line(to: NSPoint(x: x, y: y)); line.line(to: NSPoint(x: x, y: y + dy))
        }
        line.move(to: NSPoint(x: mid - short, y: mid)); line.line(to: NSPoint(x: mid + short, y: mid))
        line.move(to: NSPoint(x: mid, y: mid - short)); line.line(to: NSPoint(x: mid, y: mid + short))
        line.stroke()
        image.unlockFocus()
        guard let tiff = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff),
              let png = bitmap.representation(using: .png, properties: [:]) else { fatalError("Icon render failed") }
        let suffix = scale == 2 ? "@2x" : ""
        try png.write(to: URL(fileURLWithPath: output + "/icon_\(size)x\(size)\(suffix).png"))
    }
}
