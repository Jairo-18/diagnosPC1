/**
 * INTERFAZ — grafo de la cadena de inferencia
 * ===========================================
 *
 * Dibuja cómo el sistema llegó a sus conclusiones, en vez de contarlo.
 *
 * La base de conocimiento ES un hipergrafo dirigido: los nodos son hechos
 * (`atributo = valor`) y las reglas son hiperaristas que unen varias premisas
 * con una conclusión. Acá se materializa esa estructura a partir de la traza,
 * con las reglas dibujadas como nodos intermedios —el punto de unión de una
 * conjunción, el nodo Y del árbol— para que se vea qué premisas confluyen en
 * cada disparo.
 *
 * El layout es Sugiyama simplificado:
 *
 *   1. CAPAS      profundidad = distancia desde los hechos observados. Las capas
 *                 pares son hechos y las impares reglas, por construcción.
 *   2. ORDEN      baricentro sobre los vecinos, para reducir cruces de aristas.
 *   3. POSICIÓN   columnas de ancho fijo, cada una centrada verticalmente.
 *
 * Al hacer clic en cualquier nodo se resalta su derivación completa: hacia
 * atrás lo que lo sostiene, hacia adelante lo que produjo. Eso convierte el
 * grafo en un instrumento de auditoría y no en un adorno.
 */

import type { BaseConocimiento } from '../nucleo/baseConocimiento';
import type { Disparo, Resultado } from '../nucleo/motorInferencia';
import { el, formatoCf } from './dom';

const NS = 'http://www.w3.org/2000/svg';

const ANCHO_HECHO = 216;
const ALTO_HECHO = 48;
const ANCHO_REGLA = 68;
const ALTO_REGLA = 32;
const SEPARACION_Y = 12;
const SEPARACION_X = 76;
const MARGEN = 18;
const MAX_CARACTERES_LINEA = 30;

type TipoNodo = 'observado' | 'sintoma' | 'falla' | 'regla' | 'ausente';

interface Nodo {
  readonly id: string;
  readonly tipo: TipoNodo;
  readonly titulo: string;
  readonly detalle: string;
  readonly cf: number;
  readonly severidad?: string;
  capa: number;
  orden: number;
  x: number;
  y: number;
  readonly ancho: number;
  readonly alto: number;
}

interface Arista {
  readonly desde: string;
  readonly hasta: string;
  readonly cf: number;
  readonly negada: boolean;
}

// --------------------------------------------------------------------------- //
// Construcción del grafo a partir de la traza                                  //
// --------------------------------------------------------------------------- //

function construirModelo(
  kb: BaseConocimiento,
  resultado: Resultado,
): { nodos: Map<string, Nodo>; aristas: Arista[] } {
  const nodos = new Map<string, Nodo>();
  const aristas: Arista[] = [];

  // Solo el último disparo de cada regla refleja su aporte vigente.
  const vigentes = new Map<string, Disparo>();
  for (const disparo of resultado.traza) vigentes.set(disparo.reglaId, disparo);

  const nodoHecho = (atributo: string, valor: string): string => {
    const id = `h:${atributo}=${valor}`;
    if (!nodos.has(id)) {
      const cf = resultado.hechos.cf(atributo, valor);
      nodos.set(id, {
        id,
        tipo: tipoDeHecho(resultado, atributo, valor, cf),
        titulo: kb.etiqueta(atributo, valor),
        detalle: `${atributo} = ${valor}`,
        cf,
        severidad: atributo === 'falla' ? kb.diagnosticos.get(valor)?.severidad : undefined,
        capa: 0,
        orden: 0,
        x: 0,
        y: 0,
        ancho: ANCHO_HECHO,
        alto: ALTO_HECHO,
      });
    }
    return id;
  };

  for (const disparo of vigentes.values()) {
    const idRegla = `r:${disparo.reglaId}`;
    nodos.set(idRegla, {
      id: idRegla,
      tipo: 'regla',
      titulo: disparo.reglaId,
      detalle: disparo.descripcion,
      cf: disparo.cfAportado,
      capa: 0,
      orden: 0,
      x: 0,
      y: 0,
      ancho: ANCHO_REGLA,
      alto: ALTO_REGLA,
    });

    for (const premisa of disparo.premisas) {
      const negada = premisa.valor.startsWith('no:');
      const valor = negada ? premisa.valor.slice(3) : premisa.valor;
      aristas.push({
        desde: nodoHecho(premisa.atributo, valor),
        hasta: idRegla,
        cf: premisa.cf,
        negada,
      });
    }

    aristas.push({
      desde: idRegla,
      hasta: nodoHecho(disparo.conclusionAtributo, disparo.conclusionValor),
      cf: disparo.cfAportado,
      negada: false,
    });
  }

  return { nodos, aristas };
}

function tipoDeHecho(resultado: Resultado, atributo: string, valor: string, cf: number): TipoNodo {
  if (resultado.hechos.fueObservado(atributo, valor)) return 'observado';
  if (atributo === 'falla') return 'falla';
  if (atributo === 'sintoma') return 'sintoma';
  return Math.abs(cf) < 1e-4 ? 'ausente' : 'sintoma';
}

// --------------------------------------------------------------------------- //
// Layout                                                                       //
// --------------------------------------------------------------------------- //

function asignarCapas(nodos: Map<string, Nodo>, aristas: readonly Arista[]): void {
  const entrantes = new Map<string, string[]>();
  const salientes = new Map<string, string[]>();
  for (const arista of aristas) {
    (entrantes.get(arista.hasta) ?? entrantes.set(arista.hasta, []).get(arista.hasta)!).push(arista.desde);
    (salientes.get(arista.desde) ?? salientes.set(arista.desde, []).get(arista.desde)!).push(arista.hasta);
  }

  const capas = new Map<string, number>();
  for (const nodo of nodos.values()) {
    if (nodo.tipo === 'observado' || nodo.tipo === 'ausente') capas.set(nodo.id, 0);
  }

  for (let vuelta = 0; vuelta < 16; vuelta += 1) {
    let cambio = false;

    for (const nodo of nodos.values()) {
      if (nodo.tipo !== 'regla') continue;
      const premisas = entrantes.get(nodo.id) ?? [];
      if (premisas.some((id) => capas.get(id) === undefined)) continue;

      const capaRegla = Math.max(0, ...premisas.map((id) => capas.get(id) as number)) + 1;
      if (capas.get(nodo.id) !== capaRegla) {
        capas.set(nodo.id, capaRegla);
        cambio = true;
      }

      for (const destino of salientes.get(nodo.id) ?? []) {
        const propuesta = Math.max(capas.get(destino) ?? 0, capaRegla + 1);
        if (capas.get(destino) !== propuesta) {
          capas.set(destino, propuesta);
          cambio = true;
        }
      }
    }

    if (!cambio) break;
  }

  // Cualquier nodo que quedara sin capa (ciclo raro) va al final, visible.
  const maxima = Math.max(0, ...[...capas.values()]);
  for (const nodo of nodos.values()) {
    nodo.capa = capas.get(nodo.id) ?? maxima + 1;
  }
}

function ordenarPorBaricentro(nodos: Map<string, Nodo>, aristas: readonly Arista[]): void {
  const porCapa = new Map<number, Nodo[]>();
  for (const nodo of nodos.values()) {
    const lista = porCapa.get(nodo.capa);
    if (lista) lista.push(nodo);
    else porCapa.set(nodo.capa, [nodo]);
  }

  const capas = [...porCapa.keys()].sort((a, b) => a - b);
  for (const capa of capas) {
    porCapa.get(capa)!.forEach((nodo, indice) => {
      nodo.orden = indice;
    });
  }

  const baricentro = (nodo: Nodo, vecinos: readonly string[]): number => {
    if (vecinos.length === 0) return nodo.orden;
    let suma = 0;
    for (const id of vecinos) suma += nodos.get(id)?.orden ?? 0;
    return suma / vecinos.length;
  };

  const entrantes = new Map<string, string[]>();
  const salientes = new Map<string, string[]>();
  for (const arista of aristas) {
    (entrantes.get(arista.hasta) ?? entrantes.set(arista.hasta, []).get(arista.hasta)!).push(arista.desde);
    (salientes.get(arista.desde) ?? salientes.set(arista.desde, []).get(arista.desde)!).push(arista.hasta);
  }

  const reordenar = (capa: number, vecinos: Map<string, string[]>): void => {
    const lista = porCapa.get(capa);
    if (!lista) return;
    lista.sort((a, b) => baricentro(a, vecinos.get(a.id) ?? []) - baricentro(b, vecinos.get(b.id) ?? []));
    lista.forEach((nodo, indice) => {
      nodo.orden = indice;
    });
  };

  for (let pasada = 0; pasada < 2; pasada += 1) {
    for (const capa of capas) if (capa > 0) reordenar(capa, entrantes);
    for (const capa of [...capas].reverse()) reordenar(capa, salientes);
  }
}

function posicionar(nodos: Map<string, Nodo>): { ancho: number; alto: number } {
  const porCapa = new Map<number, Nodo[]>();
  for (const nodo of nodos.values()) {
    const lista = porCapa.get(nodo.capa);
    if (lista) lista.push(nodo);
    else porCapa.set(nodo.capa, [nodo]);
  }

  const capas = [...porCapa.keys()].sort((a, b) => a - b);
  const alturas = capas.map((capa) => {
    const lista = porCapa.get(capa)!;
    return lista.reduce((suma, nodo) => suma + nodo.alto, 0) + (lista.length - 1) * SEPARACION_Y;
  });
  const altoTotal = Math.max(0, ...alturas);

  let x = MARGEN;
  capas.forEach((capa, indice) => {
    const lista = porCapa.get(capa)!.sort((a, b) => a.orden - b.orden);
    const anchoCapa = Math.max(...lista.map((n) => n.ancho));
    let y = MARGEN + (altoTotal - (alturas[indice] as number)) / 2;

    for (const nodo of lista) {
      nodo.x = x + (anchoCapa - nodo.ancho) / 2;
      nodo.y = y;
      y += nodo.alto + SEPARACION_Y;
    }

    x += anchoCapa + SEPARACION_X;
  });

  return { ancho: x - SEPARACION_X + MARGEN, alto: altoTotal + MARGEN * 2 };
}

// --------------------------------------------------------------------------- //
// Render                                                                       //
// --------------------------------------------------------------------------- //

export function construirGrafo(kb: BaseConocimiento, resultado: Resultado): HTMLElement {
  if (resultado.traza.length === 0) {
    return el('div', { clase: 'reposo' }, [
      el('div', { clase: 'reposo__titulo', texto: 'No hay cadena que dibujar' }),
      el('p', {
        clase: 'reposo__texto',
        texto: 'Ninguna regla se activó con los síntomas observados, así que no hubo razonamiento.',
      }),
    ]);
  }

  const { nodos, aristas } = construirModelo(kb, resultado);
  asignarCapas(nodos, aristas);
  ordenarPorBaricentro(nodos, aristas);
  const { ancho, alto } = posicionar(nodos);

  const svg = svgEl('svg', {
    viewBox: `0 0 ${Math.round(ancho)} ${Math.round(alto)}`,
    width: String(Math.round(ancho)),
    height: String(Math.round(alto)),
    class: 'grafo__lienzo',
    role: 'img',
    'aria-label':
      `Grafo de inferencia con ${[...nodos.values()].filter((n) => n.tipo !== 'regla').length} hechos ` +
      `y ${[...nodos.values()].filter((n) => n.tipo === 'regla').length} reglas activadas. ` +
      `La cadena en texto está en la pestaña Hipótesis.`,
  });

  const capaAristas = svgEl('g', { class: 'grafo__aristas' });
  const capaNodos = svgEl('g', { class: 'grafo__nodos' });
  svg.append(capaAristas, capaNodos);

  const todosLosCaminos: SVGPathElement[] = [];
  for (const arista of aristas) {
    const camino = dibujarArista(nodos, arista);
    if (!camino) continue;
    capaAristas.append(camino);
    todosLosCaminos.push(camino);
  }

  const elementosNodo = new Map<string, SVGGElement>();
  for (const nodo of nodos.values()) {
    const grupo = dibujarNodo(nodo);
    elementosNodo.set(nodo.id, grupo);
    capaNodos.append(grupo);
  }

  // -- resaltado de la derivación ------------------------------------------- //

  const vecinosAtras = new Map<string, string[]>();
  const vecinosAdelante = new Map<string, string[]>();
  for (const arista of aristas) {
    (vecinosAtras.get(arista.hasta) ?? vecinosAtras.set(arista.hasta, []).get(arista.hasta)!).push(arista.desde);
    (vecinosAdelante.get(arista.desde) ?? vecinosAdelante.set(arista.desde, []).get(arista.desde)!).push(arista.hasta);
  }

  const recorrer = (inicio: string, vecinos: Map<string, string[]>): Set<string> => {
    const vistos = new Set<string>([inicio]);
    const pendientes = [inicio];
    while (pendientes.length > 0) {
      const actual = pendientes.pop() as string;
      for (const vecino of vecinos.get(actual) ?? []) {
        if (vistos.has(vecino)) continue;
        vistos.add(vecino);
        pendientes.push(vecino);
      }
    }
    return vistos;
  };

  const controles = el('div', { clase: 'grafo__controles' });

  const enfocar = (id: string | null): void => {
    svg.classList.toggle('grafo__lienzo--enfocado', id !== null);

    const activos =
      id === null ? null : new Set([...recorrer(id, vecinosAtras), ...recorrer(id, vecinosAdelante)]);

    for (const [nodoId, grupo] of elementosNodo) {
      grupo.classList.toggle('activo', activos === null || activos.has(nodoId));
    }

    // Una arista se resalta solo si sus DOS extremos están en la derivación.
    for (const camino of todosLosCaminos) {
      const activa =
        activos === null ||
        (activos.has(camino.dataset['desde'] as string) && activos.has(camino.dataset['hasta'] as string));
      camino.classList.toggle('activo', activa);
    }
  };

  for (const [id, grupo] of elementosNodo) {
    grupo.addEventListener('click', (evento) => {
      evento.stopPropagation();
      enfocar(id);
      marcarFicha(controles, id);
    });
    grupo.addEventListener('keydown', (evento) => {
      if (evento.key !== 'Enter' && evento.key !== ' ') return;
      evento.preventDefault();
      enfocar(id);
      marcarFicha(controles, id);
    });
  }
  svg.addEventListener('click', () => {
    enfocar(null);
    marcarFicha(controles, null);
  });

  // -- controles -------------------------------------------------------------- //

  const verTodo = el('button', {
    clase: 'ficha ficha--accion',
    texto: 'Ver todo',
    attrs: { type: 'button' },
    dataset: { foco: '' },
  });
  verTodo.addEventListener('click', () => {
    enfocar(null);
    marcarFicha(controles, null);
  });
  controles.append(el('span', { clase: 'grafo__rotulo', texto: 'Trazar hasta' }), verTodo);

  for (const puntuado of resultado.diagnosticos.slice(0, 5)) {
    const id = `h:falla=${puntuado.diagnostico.id}`;
    if (!nodos.has(id)) continue;
    const ficha = el('button', {
      clase: 'ficha ficha--accion',
      texto: `${puntuado.diagnostico.nombre} · ${puntuado.porcentaje}%`,
      attrs: { type: 'button' },
      dataset: { foco: id },
    });
    ficha.addEventListener('click', () => {
      enfocar(id);
      marcarFicha(controles, id);
    });
    controles.append(ficha);
  }

  const principal = resultado.diagnosticos[0];
  if (principal) {
    const id = `h:falla=${principal.diagnostico.id}`;
    if (nodos.has(id)) {
      enfocar(id);
      marcarFicha(controles, id);
    }
  }

  return el('div', { clase: 'grafo' }, [
    controles,
    el('div', { clase: 'grafo__marco' }, [svg]),
    leyenda(),
  ]);
}

function marcarFicha(controles: HTMLElement, id: string | null): void {
  for (const ficha of controles.querySelectorAll<HTMLElement>('.ficha--accion')) {
    ficha.classList.toggle('ficha--activa', (ficha.dataset['foco'] ?? '') === (id ?? ''));
  }
}

function dibujarArista(nodos: Map<string, Nodo>, arista: Arista): SVGPathElement | null {
  const desde = nodos.get(arista.desde);
  const hasta = nodos.get(arista.hasta);
  if (!desde || !hasta) return null;

  const x1 = desde.x + desde.ancho;
  const y1 = desde.y + desde.alto / 2;
  const x2 = hasta.x;
  const y2 = hasta.y + hasta.alto / 2;
  const curva = Math.max(18, Math.min(48, (x2 - x1) / 2));

  const camino = svgEl('path', {
    d: `M ${x1} ${y1} C ${x1 + curva} ${y1}, ${x2 - curva} ${y2}, ${x2} ${y2}`,
    class: `arista${arista.cf < 0 ? ' arista--contra' : ''}${arista.negada ? ' arista--negada' : ''}`,
    'stroke-width': String(1 + Math.min(2, Math.abs(arista.cf) * 2)),
  });
  camino.dataset['desde'] = arista.desde;
  camino.dataset['hasta'] = arista.hasta;
  return camino;
}

function dibujarNodo(nodo: Nodo): SVGGElement {
  const clases = ['nodo', `nodo--${nodo.tipo}`];
  if (nodo.severidad) clases.push(`nodo--sev-${nodo.severidad}`);

  const grupo = svgEl('g', {
    class: clases.join(' '),
    transform: `translate(${nodo.x} ${nodo.y})`,
    tabindex: '0',
    role: 'button',
  });

  grupo.append(
    svgEl('title', {}, `${nodo.titulo}\n${nodo.detalle}\nCF ${formatoCf(nodo.cf)}`),
    svgEl('rect', {
      width: String(nodo.ancho),
      height: String(nodo.alto),
      rx: '3',
      class: 'nodo__caja',
    }),
  );

  if (nodo.tipo === 'regla') {
    grupo.append(
      svgEl('text', { x: String(nodo.ancho / 2), y: '13', class: 'nodo__id' }, nodo.titulo),
      svgEl('text', { x: String(nodo.ancho / 2), y: '25', class: 'nodo__cf' }, formatoCf(nodo.cf)),
    );
    return grupo;
  }

  const lineas = partirTexto(nodo.titulo, MAX_CARACTERES_LINEA, 2);
  const inicio = lineas.length === 1 ? 21 : 16;
  lineas.forEach((linea, indice) => {
    grupo.append(svgEl('text', { x: '10', y: String(inicio + indice * 13), class: 'nodo__titulo' }, linea));
  });
  grupo.append(
    svgEl('text', { x: '10', y: String(nodo.alto - 9), class: 'nodo__detalle' }, nodo.detalle),
    svgEl(
      'text',
      { x: String(nodo.ancho - 10), y: String(nodo.alto - 9), class: 'nodo__cf', 'text-anchor': 'end' },
      formatoCf(nodo.cf),
    ),
  );

  return grupo;
}

function leyenda(): HTMLElement {
  const entradas: ReadonlyArray<[string, string]> = [
    ['observado', 'Observado por el técnico'],
    ['sintoma', 'Síntoma deducido'],
    ['regla', 'Regla activada'],
    ['falla', 'Falla concluida'],
  ];

  const contenedor = el('div', { clase: 'grafo__leyenda' });
  for (const [tipo, texto] of entradas) {
    contenedor.append(
      el('span', { clase: 'leyenda__item' }, [
        el('span', { clase: `leyenda__muestra leyenda__muestra--${tipo}` }),
        el('span', { texto }),
      ]),
    );
  }
  contenedor.append(
    el('span', { clase: 'leyenda__nota', texto: 'Clic en cualquier nodo para trazar su derivación' }),
  );
  return contenedor;
}

// --------------------------------------------------------------------------- //

function svgEl<K extends keyof SVGElementTagNameMap>(
  etiqueta: K,
  atributos: Record<string, string> = {},
  texto?: string,
): SVGElementTagNameMap[K] {
  const nodo = document.createElementNS(NS, etiqueta);
  for (const [nombre, valor] of Object.entries(atributos)) nodo.setAttribute(nombre, valor);
  if (texto !== undefined) nodo.textContent = texto;
  return nodo;
}

/** Parte una etiqueta en líneas, sin cortar palabras, con elipsis al desbordar. */
function partirTexto(texto: string, maximo: number, lineas: number): string[] {
  const palabras = texto.split(/\s+/);
  const resultado: string[] = [];
  let actual = '';

  for (const palabra of palabras) {
    const tentativa = actual.length === 0 ? palabra : `${actual} ${palabra}`;
    if (tentativa.length <= maximo) {
      actual = tentativa;
      continue;
    }
    resultado.push(actual);
    actual = palabra;
    if (resultado.length === lineas) break;
  }

  if (resultado.length < lineas && actual.length > 0) resultado.push(actual);

  if (resultado.length === lineas) {
    const ultima = resultado[lineas - 1] as string;
    const consumido = resultado.join(' ').length;
    if (consumido < texto.length) {
      resultado[lineas - 1] = `${ultima.slice(0, Math.max(0, maximo - 1))}…`;
    }
  }

  return resultado.length > 0 ? resultado : [texto.slice(0, maximo)];
}
