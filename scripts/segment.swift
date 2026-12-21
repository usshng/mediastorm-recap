// Máscara de persona y caja de la cara de cada foto, con Vision (todo en local).
import Foundation
import Vision
import CoreImage
import AppKit
let args = CommandLine.arguments
let outDir = args[1]
let ctx = CIContext()
for path in args.dropFirst(2) {
  let url = URL(fileURLWithPath: path)
  guard let img = NSImage(contentsOf: url), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { continue }
  let seg = VNGeneratePersonSegmentationRequest()
  seg.qualityLevel = .accurate
  seg.outputPixelFormat = kCVPixelFormatType_OneComponent8
  let face = VNDetectFaceLandmarksRequest()
  try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([seg, face])
  let name = url.deletingPathExtension().lastPathComponent
  if let buf = seg.results?.first?.pixelBuffer {
    let ci = CIImage(cvPixelBuffer: buf)
    let sx = CGFloat(cg.width) / ci.extent.width, sy = CGFloat(cg.height) / ci.extent.height
    let scaled = ci.transformed(by: CGAffineTransform(scaleX: sx, y: sy))
    try? ctx.writePNGRepresentation(of: scaled, to: URL(fileURLWithPath: "\(outDir)/\(name)-mask.png"), format: .L8, colorSpace: CGColorSpaceCreateDeviceGray())
  }
  if let f = face.results?.first {
    let b = f.boundingBox, W = Double(cg.width), H = Double(cg.height)
    var chin = ""
    if let c = f.landmarks?.faceContour {
      let pts = c.pointsInImage(imageSize: CGSize(width: W, height: H))
      chin = pts.map { "\(Int($0.x)),\(Int(H - Double($0.y)))" }.joined(separator: " ")
    }
    print("\(name)|\(Int(b.minX * W)),\(Int((1 - b.maxY) * H)),\(Int(b.width * W)),\(Int(b.height * H))|\(chin)")
  }
}
