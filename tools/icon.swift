// Draws the app icon at every size macOS wants, in the layered "Liquid Glass" style:
// a squircle tile, a tinted glass bubble behind, a clear glass bubble in front with a command prompt on it.
// Usage: swift icon.swift out.iconset [preview.png]
import Cocoa

let out = URL(fileURLWithPath: CommandLine.arguments[1])
try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)

func hex(_ v: UInt32, _ a: CGFloat = 1) -> NSColor {
    NSColor(srgbRed: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: a)
}

/// Apple's continuous-corner tile shape (a superellipse), not a plain rounded rectangle.
func squircle(_ r: CGRect, _ n: CGFloat = 5) -> NSBezierPath {
    let path = NSBezierPath(), steps = 360
    for i in 0...steps {
        let t = CGFloat(i) / CGFloat(steps) * 2 * .pi, c = cos(t), s = sin(t)
        let p = NSPoint(x: r.midX + r.width / 2 * copysign(pow(abs(c), 2 / n), c),
                        y: r.midY + r.height / 2 * copysign(pow(abs(s), 2 / n), s))
        if i == 0 { path.move(to: p) } else { path.line(to: p) }
    }
    path.close()
    return path
}

/// A speech bubble as one outline: a rounded body with a soft tail at the bottom on the given side.
func bubble(_ r: CGRect, radius R: CGFloat, tailLeft: Bool, s: CGFloat) -> NSBezierPath {
    let p = NSBezierPath()
    p.move(to: NSPoint(x: r.minX + R, y: r.minY))
    p.curve(to: NSPoint(x: r.minX + R - 40 * s, y: r.minY - 80 * s),
            controlPoint1: NSPoint(x: r.minX + R - 4 * s, y: r.minY - 34 * s), controlPoint2: NSPoint(x: r.minX + R - 20 * s, y: r.minY - 62 * s))
    p.curve(to: NSPoint(x: r.minX + R + 96 * s, y: r.minY),
            controlPoint1: NSPoint(x: r.minX + R + 16 * s, y: r.minY - 62 * s), controlPoint2: NSPoint(x: r.minX + R + 60 * s, y: r.minY - 8 * s))
    p.line(to: NSPoint(x: r.maxX - R, y: r.minY))
    p.appendArc(withCenter: NSPoint(x: r.maxX - R, y: r.minY + R), radius: R, startAngle: 270, endAngle: 360)
    p.line(to: NSPoint(x: r.maxX, y: r.maxY - R))
    p.appendArc(withCenter: NSPoint(x: r.maxX - R, y: r.maxY - R), radius: R, startAngle: 0, endAngle: 90)
    p.line(to: NSPoint(x: r.minX + R, y: r.maxY))
    p.appendArc(withCenter: NSPoint(x: r.minX + R, y: r.maxY - R), radius: R, startAngle: 90, endAngle: 180)
    p.line(to: NSPoint(x: r.minX, y: r.minY + R))
    p.appendArc(withCenter: NSPoint(x: r.minX + R, y: r.minY + R), radius: R, startAngle: 180, endAngle: 270)
    p.close()
    if !tailLeft {
        var flip = AffineTransform(translationByX: r.midX, byY: 0)
        flip.scale(x: -1, y: 1)
        flip.translate(x: -r.midX, y: 0)
        p.transform(using: flip)
    }
    return p
}

/// A rim that is bright along the top and fades down the sides, like light catching the edge of glass.
func rim(_ path: NSBezierPath, width: CGFloat, top: CGFloat, bottom: CGFloat) {
    guard let cg = NSGraphicsContext.current?.cgContext else { return }
    let box = path.bounds
    cg.saveGState()
    cg.addPath(path.cgPath)
    cg.setLineWidth(width)
    cg.replacePathWithStrokedPath()
    cg.clip()
    NSGradient(colors: [NSColor(white: 1, alpha: top), NSColor(white: 1, alpha: top * 0.45), NSColor(white: 1, alpha: bottom)],
               atLocations: [0, 0.45, 1], colorSpace: .sRGB)!.draw(in: box.insetBy(dx: -width, dy: -width), angle: -90)
    cg.restoreGState()
}

/// Glass: a translucent fill, a bright rim that is strongest along the top, and a soft highlight near the top edge.
func glass(_ path: NSBezierPath, tint: NSColor, s: CGFloat, strength: CGFloat) {
    let box = path.bounds
    NSGraphicsContext.saveGraphicsState()
    let shadow = NSShadow()
    shadow.shadowColor = NSColor(white: 0, alpha: 0.32)
    shadow.shadowBlurRadius = 46 * s
    shadow.shadowOffset = NSSize(width: 0, height: -22 * s)
    shadow.set()
    tint.withAlphaComponent(0.001).setFill()
    path.fill()
    NSGraphicsContext.restoreGraphicsState()

    NSGraphicsContext.saveGraphicsState()
    path.addClip()
    NSGradient(colors: [tint.withAlphaComponent(0.30 * strength + 0.25), tint.withAlphaComponent(0.10 * strength + 0.08)])!.draw(in: box, angle: -90)
    NSGradient(colors: [NSColor(white: 1, alpha: 0.30 * strength), NSColor(white: 1, alpha: 0)], atLocations: [0, 0.55], colorSpace: .sRGB)!.draw(in: box, angle: -90)
    NSGraphicsContext.restoreGraphicsState()

    rim(path, width: 7 * s, top: 0.85, bottom: 0.18)
}

func draw(px: Int) -> NSBitmapImageRep {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                               colorSpaceName: .calibratedRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    NSGraphicsContext.current?.imageInterpolation = .high
    let s = CGFloat(px) / 1024

    // the tile, on Apple's 824-point icon grid
    let tileRect = NSRect(x: 100 * s, y: 100 * s, width: 824 * s, height: 824 * s), tile = squircle(tileRect)
    NSGraphicsContext.saveGraphicsState()
    let lift = NSShadow()
    lift.shadowColor = NSColor(white: 0, alpha: 0.35)
    lift.shadowBlurRadius = 28 * s
    lift.shadowOffset = NSSize(width: 0, height: -12 * s)
    lift.set()
    hex(0x2B1E78).setFill()
    tile.fill()
    NSGraphicsContext.restoreGraphicsState()

    NSGraphicsContext.saveGraphicsState()
    tile.addClip()
    NSGradient(colors: [hex(0x7A6CFF), hex(0x4A36D6), hex(0x1E1556)], atLocations: [0, 0.5, 1], colorSpace: .sRGB)!.draw(in: tileRect, angle: -70)
    NSGradient(colors: [NSColor(white: 1, alpha: 0.24), NSColor(white: 1, alpha: 0)])!
        .draw(fromCenter: NSPoint(x: 330 * s, y: 860 * s), radius: 0, toCenter: NSPoint(x: 330 * s, y: 860 * s), radius: 560 * s, options: [])

    // the tinted bubble behind, up and to the right
    let back = bubble(NSRect(x: 430 * s, y: 520 * s, width: 380 * s, height: 270 * s), radius: 110 * s, tailLeft: false, s: s)
    glass(back, tint: hex(0x3FE3D2), s: s, strength: 1.4)

    // the clear bubble in front, with the command prompt
    let front = bubble(NSRect(x: 214 * s, y: 286 * s, width: 500 * s, height: 360 * s), radius: 140 * s, tailLeft: true, s: s)
    glass(front, tint: NSColor.white, s: s, strength: 1)

    let prompt = NSBezierPath()
    prompt.lineWidth = 42 * s
    prompt.lineCapStyle = .round
    prompt.lineJoinStyle = .round
    prompt.move(to: NSPoint(x: 320 * s, y: 540 * s))
    prompt.line(to: NSPoint(x: 410 * s, y: 466 * s))
    prompt.line(to: NSPoint(x: 320 * s, y: 392 * s))
    prompt.move(to: NSPoint(x: 466 * s, y: 392 * s))
    prompt.line(to: NSPoint(x: 600 * s, y: 392 * s))
    NSGraphicsContext.saveGraphicsState()
    let ink = NSShadow()
    ink.shadowColor = hex(0x1B1260, 0.45)
    ink.shadowBlurRadius = 10 * s
    ink.shadowOffset = NSSize(width: 0, height: -5 * s)
    ink.set()
    NSColor.white.setStroke()
    prompt.stroke()
    NSGraphicsContext.restoreGraphicsState()
    NSGraphicsContext.restoreGraphicsState()

    // the tile's own glass edge
    rim(tile, width: 7 * s, top: 0.55, bottom: 0.12)

    NSGraphicsContext.current?.flushGraphics()
    return rep
}

for base in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let rep = draw(px: base * scale)
        try rep.representation(using: .png, properties: [:])!.write(to: out.appendingPathComponent("icon_\(base)x\(base)\(scale == 2 ? "@2x" : "").png"))
    }
}
if CommandLine.arguments.count > 2 {
    try draw(px: 1024).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
}
