/**
 * Utilidades mínimas de construcción de DOM.
 *
 * Se usa `textContent` en todos lados, nunca `innerHTML`: construir la interfaz
 * concatenando strings de HTML es la puerta de entrada más común a un XSS.
 */

interface Props {
  clase?: string;
  texto?: string;
  attrs?: Record<string, string>;
  dataset?: Record<string, string>;
}

type Hijo = Node | string | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(
  etiqueta: K,
  props: Props = {},
  hijos: Hijo[] = [],
): HTMLElementTagNameMap[K] {
  const nodo = document.createElement(etiqueta);

  if (props.clase !== undefined) nodo.className = props.clase;
  if (props.texto !== undefined) nodo.textContent = props.texto;

  for (const [nombre, valor] of Object.entries(props.attrs ?? {})) {
    nodo.setAttribute(nombre, valor);
  }
  for (const [nombre, valor] of Object.entries(props.dataset ?? {})) {
    nodo.dataset[nombre] = valor;
  }
  for (const hijo of hijos) {
    if (hijo === null || hijo === undefined || hijo === false) continue;
    nodo.append(hijo);
  }

  return nodo;
}

export function vaciar(nodo: HTMLElement): void {
  nodo.replaceChildren();
}

/** Formatea un factor de certeza con signo explícito: `+0.76`, `-0.80`. */
export function formatoCf(cf: number): string {
  return `${cf >= 0 ? '+' : '−'}${Math.abs(cf).toFixed(2)}`;
}

export function plural(cantidad: number, singular: string, pluralForma: string): string {
  return `${cantidad} ${cantidad === 1 ? singular : pluralForma}`;
}
