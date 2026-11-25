import { useEffect, useRef } from 'react';
import QRCode from 'qrcode';

const MARGIN = 2;

/**
 * Dibuja un QR en <canvas>.
 *  - Corrección de errores "L": el contenido (JWS + MAC ≈ 1 KB) es largo y en una pantalla no hay daño
 *    físico, así que se prioriza tener módulos más grandes.
 *  - Escala ENTERA por módulo (≥ 4 px y ≥ tamaño en pantalla × devicePixelRatio): con escalas
 *    fraccionarias los módulos salen de 2 y 3 px alternados y los lectores fallan.
 *  - Siempre oscuro sobre blanco: muchos lectores no decodifican QR invertidos.
 */
export default function QrCanvas({ value, size = 320, className, label }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!value || !canvas) return;
    try {
      const modules = QRCode.create(value, { errorCorrectionLevel: 'L' }).modules.size + MARGIN * 2;
      const target = size * Math.min(3, window.devicePixelRatio || 1);
      const scale = Math.max(4, Math.ceil(target / modules));
      QRCode.toCanvas(canvas, value, { errorCorrectionLevel: 'L', margin: MARGIN, scale, color: { dark: '#1F1418', light: '#FFFFFF' } })
        .then(() => {
          // la librería fija width/height en px; el tamaño visual lo controla el CSS
          canvas.style.width = '100%';
          canvas.style.height = 'auto';
        })
        .catch(() => {});
    } catch {
      /* contenido demasiado largo para un QR: no debería ocurrir con el formato B1 */
    }
  }, [value, size]);
  return <canvas ref={ref} className={className} role="img" aria-label={label || 'Código QR'} style={{ width: '100%', height: 'auto', aspectRatio: '1' }} />;
}
