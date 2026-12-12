import { Resvg } from '@resvg/resvg-js';

/** SVG to PNG for email and push images. If rendering fails (for example no fonts or an unusual SVG) it returns null and the alert goes out without a picture. */
export function svgToPng(svg: string, width = 960): Uint8Array | null {
  try { return new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: { loadSystemFonts: true, defaultFontFamily: 'DejaVu Sans' }, background: '#0b0e13' }).render().asPng(); } catch { return null; }
}
