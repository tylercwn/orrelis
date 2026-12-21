// Draws the app icon (a small branching tree of orbs) at every size macOS wants. Usage: swift icon.swift out.iconset
import Cocoa

let out = URL(fileURLWithPath: CommandLine.arguments[1])
try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
func rgb(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat) -> NSColor { NSColor(red: r / 255, green: g / 255, blue: b / 255, alpha: 1) }

for base in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let px = base * scale
        let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                   colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        let s = CGFloat(px) / 1024
        let tile = NSBezierPath(roundedRect: NSRect(x: 100 * s, y: 100 * s, width: 824 * s, height: 824 * s), xRadius: 190 * s, yRadius: 190 * s)
        NSGradient(starting: rgb(11, 11, 19), ending: rgb(38, 24, 74))!.draw(in: tile, angle: 90)
        let root = NSPoint(x: 512 * s, y: 250 * s), fork = NSPoint(x: 512 * s, y: 470 * s)
        let tips = [NSPoint(x: 310 * s, y: 690 * s), NSPoint(x: 512 * s, y: 780 * s), NSPoint(x: 714 * s, y: 690 * s)]
        let lines = NSBezierPath()
        lines.lineWidth = 26 * s
        lines.lineCapStyle = .round
        lines.move(to: root)
        lines.line(to: fork)
        for tip in tips {
            lines.move(to: fork)
            lines.curve(to: tip, controlPoint1: NSPoint(x: fork.x, y: fork.y + 130 * s), controlPoint2: NSPoint(x: tip.x, y: tip.y - 130 * s))
        }
        rgb(150, 116, 240).setStroke()
        lines.stroke()
        for (point, radius, colour) in [(root, 56.0, rgb(165, 132, 255)), (fork, 44, rgb(165, 132, 255)), (tips[0], 62, rgb(95, 155, 255)), (tips[1], 78, rgb(190, 160, 255)), (tips[2], 62, rgb(95, 155, 255))] {
            let r = CGFloat(radius) * s
            let glow = NSShadow()
            glow.shadowColor = colour
            glow.shadowBlurRadius = 60 * s
            NSGraphicsContext.saveGraphicsState()
            glow.set()
            colour.setFill()
            NSBezierPath(ovalIn: NSRect(x: point.x - r, y: point.y - r, width: r * 2, height: r * 2)).fill()
            NSGraphicsContext.restoreGraphicsState()
            NSColor.white.setFill()
            NSBezierPath(ovalIn: NSRect(x: point.x - r * 0.4, y: point.y - r * 0.4, width: r * 0.8, height: r * 0.8)).fill()
        }
        NSGraphicsContext.current?.flushGraphics()
        try rep.representation(using: .png, properties: [:])!.write(to: out.appendingPathComponent("icon_\(base)x\(base)\(scale == 2 ? "@2x" : "").png"))
    }
}
