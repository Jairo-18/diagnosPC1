/**
 * Elemento firma de la interfaz: el medidor segmentado.
 *
 * La certeza se lee como en un instrumento de banco: 20 segmentos, cada uno
 * vale 5 %. Una barra continua sugeriría una precisión que un factor de certeza
 * no tiene; la escala discreta dice la verdad sobre la medición.
 *
 * Vive aparte porque lo usan las dos rutas de razonamiento: la lectura final
 * del modo progresivo y el seguimiento en vivo de la consulta guiada.
 */

import { el } from './dom';

const SEGMENTOS = 20;

export function medidor(porcentaje: number, tenue = false): HTMLElement {
  const acotado = Math.max(0, Math.min(100, porcentaje));
  const vivos = Math.round((acotado / 100) * SEGMENTOS);

  const barra = el('div', {
    clase: `medidor${tenue ? ' medidor--tenue' : ''}`,
    attrs: { role: 'img', 'aria-label': `Certeza ${acotado} por ciento` },
  });

  for (let i = 0; i < SEGMENTOS; i += 1) {
    const segmento = el('span', { clase: `medidor__seg${i < vivos ? ' medidor__seg--vivo' : ''}` });
    segmento.style.setProperty('--i', String(i));
    barra.append(segmento);
  }

  return barra;
}

export function chipSeveridad(severidad: string): HTMLElement {
  const textos: Record<string, string> = {
    baja: 'Severidad baja',
    media: 'Severidad media',
    alta: 'Severidad alta',
    critica: 'Crítica',
  };
  return el('span', { clase: `chip chip--${severidad}`, texto: textos[severidad] ?? severidad });
}
