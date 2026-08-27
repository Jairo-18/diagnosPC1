/**
 * INTERFAZ — panel de consulta guiada
 * ===================================
 *
 * La entrada de las rutas regresiva e híbrida: una pregunta por vez, elegida
 * por el motor regresivo según las hipótesis que siguen vivas.
 *
 * Muestra siempre POR QUÉ pregunta lo que pregunta. Un sistema que interroga
 * sin justificar se siente arbitrario, y el técnico deja de confiar en él antes
 * de llegar al diagnóstico.
 */

import type { Consulta, MotivoCierre } from '../nucleo/consulta';
import type { Candidata } from '../nucleo/motorRegresivo';
import type { Opcion, Pregunta } from '../nucleo/tipos';
import { el, vaciar } from './dom';

const MOTIVOS: Record<MotivoCierre, { titulo: string; detalle: string }> = {
  confianza: {
    titulo: 'Cerrada por confianza suficiente',
    detalle:
      'La hipótesis líder superó el umbral de certeza y le saca ventaja clara a la segunda. Seguir preguntando no cambiaría la conclusión.',
  },
  'sin-preguntas': {
    titulo: 'Cerrada por frontera vacía',
    detalle:
      'Ninguna pregunta pendiente puede mover ya a una hipótesis viva. Todo lo que la base sabe preguntar sobre este caso, se preguntó.',
  },
  agotado: {
    titulo: 'Cerrada por agotamiento',
    detalle: 'Se recorrieron todas las preguntas de la base de conocimiento.',
  },
};

export interface OpcionesPanelConsulta {
  readonly consulta: Consulta;
  readonly alResponder: () => void;
  readonly alReiniciar: () => void;
}

export class PanelConsulta {
  readonly elemento: HTMLElement;

  private readonly cuerpo: HTMLElement;
  private readonly estado: HTMLElement;
  private readonly botonDeshacer: HTMLButtonElement;

  constructor(private readonly opciones: OpcionesPanelConsulta) {
    this.cuerpo = el('div', { clase: 'panel__cuerpo' });
    this.estado = el('span', { clase: 'consola__estado' });

    this.botonDeshacer = el('button', {
      clase: 'boton',
      texto: 'Deshacer',
      attrs: { type: 'button' },
    });
    this.botonDeshacer.addEventListener('click', () => {
      this.opciones.consulta.deshacer();
      this.opciones.alResponder();
    });

    const reiniciar = el('button', { clase: 'boton', texto: 'Reiniciar', attrs: { type: 'button' } });
    reiniciar.addEventListener('click', () => this.opciones.alReiniciar());

    this.elemento = el('section', { clase: 'panel panel--entrada' }, [
      el('header', { clase: 'panel__cabecera' }, [
        el('span', { clase: 'panel__indice', texto: '01' }),
        el('h2', { clase: 'panel__titulo', texto: 'Consulta guiada' }),
        el('p', {
          clase: 'panel__nota',
          texto:
            this.opciones.consulta.modo === 'hibrida'
              ? 'Tamizaje y luego búsqueda dirigida'
              : 'Búsqueda dirigida por objetivos',
        }),
      ]),
      this.cuerpo,
      el('footer', { clase: 'consola' }, [this.botonDeshacer, reiniciar, this.estado]),
    ]);

    this.refrescar();
  }

  // -- render ----------------------------------------------------------------- //

  refrescar(): void {
    const { consulta } = this.opciones;
    vaciar(this.cuerpo);

    const paso = consulta.respuestas.length;
    this.botonDeshacer.disabled = !consulta.puedeDeshacer;
    this.estado.textContent = `${paso} ${paso === 1 ? 'pregunta' : 'preguntas'} · ${
      consulta.hipotesis().filter((h) => h.estado === 'en-juego').length
    } en juego`;

    const siguiente = consulta.siguiente();

    if (siguiente) this.cuerpo.append(this.pintarPregunta(siguiente.pregunta, siguiente.candidata, paso + 1));
    else this.cuerpo.append(this.pintarCierre());

    if (consulta.respuestas.length > 0) this.cuerpo.append(this.pintarHistorial());
  }

  // -- pregunta actual --------------------------------------------------------- //

  private pintarPregunta(pregunta: Pregunta, candidata: Candidata | null, paso: number): HTMLElement {
    const bloque = el('section', { clase: 'paso' }, [
      el('div', { clase: 'paso__cabecera' }, [
        el('span', { clase: 'paso__indice', texto: String(paso).padStart(2, '0') }),
        el('span', {
          clase: 'paso__fase',
          texto: this.opciones.consulta.enTamizaje ? 'Tamizaje inicial' : 'Búsqueda dirigida',
        }),
        el('span', { clase: 'paso__costo', texto: costoEnPalabras(pregunta.costo) }),
      ]),
      el('h3', { clase: 'paso__pregunta', texto: pregunta.texto }),
    ]);

    bloque.append(
      pregunta.tipo === 'multiple' ? this.pintarMultiple(pregunta) : this.pintarUnica(pregunta),
    );

    const noSe = el('button', {
      clase: 'boton boton--suave',
      texto: 'No lo sé',
      attrs: { type: 'button' },
    });
    noSe.addEventListener('click', () => this.responder(pregunta, []));

    bloque.append(
      el('div', { clase: 'paso__salida' }, [
        noSe,
        el('span', {
          clase: 'paso__aclaracion',
          texto: 'Descarta las reglas que dependen de este dato y sigue con el resto.',
        }),
      ]),
      this.pintarMotivo(candidata),
    );

    return bloque;
  }

  private pintarUnica(pregunta: Pregunta): HTMLElement {
    const contenedor = el('div', { clase: 'opciones' });
    for (const opcion of pregunta.opciones) {
      const boton = el('button', {
        clase: 'opcion opcion--directa',
        texto: opcion.etiqueta,
        attrs: { type: 'button' },
      });
      boton.addEventListener('click', () => this.responder(pregunta, [opcion.valor]));
      contenedor.append(boton);
    }
    return contenedor;
  }

  private pintarMultiple(pregunta: Pregunta): HTMLElement {
    const marcados = new Set<string>();
    const contenedor = el('div', { clase: 'opciones' });
    const entradas = new Map<string, HTMLInputElement>();

    const sincronizar = (): void => {
      for (const [valor, entrada] of entradas) entrada.checked = marcados.has(valor);
    };

    for (const opcion of pregunta.opciones) {
      const entrada = el('input', { attrs: { type: 'checkbox', value: opcion.valor } });
      entradas.set(opcion.valor, entrada);
      entrada.addEventListener('click', () => {
        aplicarExclusivas(pregunta.opciones, marcados, opcion, entrada.checked);
        sincronizar();
      });
      contenedor.append(el('label', { clase: 'opcion' }, [entrada, el('span', { texto: opcion.etiqueta })]));
    }

    const confirmar = el('button', {
      clase: 'boton boton--principal',
      texto: 'Continuar',
      attrs: { type: 'button' },
    });
    confirmar.addEventListener('click', () => this.responder(pregunta, [...marcados]));

    return el('div', {}, [contenedor, el('div', { clase: 'paso__confirmar' }, [confirmar])]);
  }

  /** El "por qué te pregunto esto": qué hipótesis vivas dependen del dato. */
  private pintarMotivo(candidata: Candidata | null): HTMLElement {
    const bloque = el('div', { clase: 'motivo' }, [
      el('div', { clase: 'rotulo', texto: 'Por qué esta pregunta' }),
    ]);

    if (!candidata) {
      bloque.append(
        el('p', {
          clase: 'motivo__texto',
          texto:
            'Tamizaje inicial: una observación barata que cualquiera puede hacer sin abrir el equipo. Sirve para descartar mucho con poco antes de empezar a buscar dirigido.',
        }),
      );
      return bloque;
    }

    const nombres = candidata.sirveA.map((d) => d.nombre);
    const visibles = nombres.slice(0, 4);
    const resto = nombres.length - visibles.length;

    bloque.append(
      el('p', {
        clase: 'motivo__texto',
        texto: `Discrimina entre ${nombres.length} ${nombres.length === 1 ? 'hipótesis viva' : 'hipótesis vivas'}:`,
      }),
      el('div', { clase: 'motivo__lista' }, [
        ...visibles.map((nombre) => el('span', { clase: 'ficha', texto: nombre })),
        resto > 0 ? el('span', { clase: 'ficha ficha--resto', texto: `+${resto}` }) : null,
      ]),
    );

    return bloque;
  }

  // -- cierre ------------------------------------------------------------------ //

  private pintarCierre(): HTMLElement {
    const { consulta } = this.opciones;
    const motivo = consulta.cerrar();
    const texto = motivo ? MOTIVOS[motivo] : MOTIVOS.agotado;
    const total = consulta.respuestas.length;
    const totalBase = consulta.hipotesis().length;

    const nueva = el('button', {
      clase: 'boton boton--principal',
      texto: 'Nueva consulta',
      attrs: { type: 'button' },
    });
    nueva.addEventListener('click', () => this.opciones.alReiniciar());

    return el('section', { clase: 'cierre' }, [
      el('div', { clase: 'cierre__eyebrow', texto: 'Consulta terminada' }),
      el('h3', { clase: 'cierre__titulo', texto: texto.titulo }),
      el('p', { clase: 'cierre__detalle', texto: texto.detalle }),
      el('div', { clase: 'cierre__cifras' }, [
        cifra(String(total), total === 1 ? 'pregunta hecha' : 'preguntas hechas'),
        cifra(String(totalBase), 'fallas evaluadas'),
        cifra(
          String(consulta.hipotesis().filter((h) => h.estado === 'descartada').length),
          'descartadas',
        ),
      ]),
      el('div', { clase: 'cierre__acciones' }, [nueva]),
    ]);
  }

  // -- historial ---------------------------------------------------------------- //

  private pintarHistorial(): HTMLElement {
    const grupo = el('section', { clase: 'grupo grupo--historial' }, [
      el('div', { clase: 'grupo__titulo' }, [
        document.createTextNode('Respuestas'),
        el('span', { clase: 'grupo__nota', texto: 'en orden de consulta' }),
      ]),
    ]);

    this.opciones.consulta.respuestas.forEach((respuesta, indice) => {
      grupo.append(
        el('div', { clase: 'respuesta' }, [
          el('span', { clase: 'respuesta__indice', texto: String(indice + 1).padStart(2, '0') }),
          el('span', { clase: 'respuesta__texto' }, [
            document.createTextNode(respuesta.pregunta.texto),
            el('span', {
              clase: `respuesta__valor${respuesta.etiquetas.length === 0 ? ' respuesta__valor--vacio' : ''}`,
              texto:
                respuesta.etiquetas.length > 0 ? respuesta.etiquetas.join(' · ') : 'sin dato disponible',
            }),
          ]),
          el('span', {
            clase: `marca-fase marca-fase--${respuesta.fase}`,
            texto: respuesta.fase === 'tamizaje' ? 'tamizaje' : 'dirigida',
          }),
        ]),
      );
    });

    return grupo;
  }

  private responder(pregunta: Pregunta, valores: readonly string[]): void {
    this.opciones.consulta.responder(pregunta, valores);
    this.opciones.alResponder();
  }
}

// --------------------------------------------------------------------------- //

function aplicarExclusivas(
  opciones: readonly Opcion[],
  marcados: Set<string>,
  opcion: Opcion,
  marcado: boolean,
): void {
  if (!marcado) {
    marcados.delete(opcion.valor);
    return;
  }
  if (opcion.exclusiva) marcados.clear();
  else for (const exclusiva of opciones.filter((o) => o.exclusiva)) marcados.delete(exclusiva.valor);
  marcados.add(opcion.valor);
}

function costoEnPalabras(costo: number): string {
  if (costo >= 3) return 'requiere abrir el equipo';
  if (costo === 2) return 'requiere revisar';
  return 'observación directa';
}

function cifra(valor: string, etiqueta: string): HTMLElement {
  return el('div', { clase: 'cifra' }, [
    el('span', { clase: 'cifra__valor', texto: valor }),
    el('span', { clase: 'cifra__etiqueta', texto: etiqueta }),
  ]);
}
