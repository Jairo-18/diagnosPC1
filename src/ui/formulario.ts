/**
 * INTERFAZ — panel de observación
 * ===============================
 *
 * Componente 4 de 4 (entrada).
 *
 * Toda la entrada es de OPCIONES CERRADAS: radios y casillas generadas a partir
 * de las preguntas de la base de conocimiento. No hay texto libre, y eso es una
 * decisión de diseño, no una limitación:
 *
 *   - el motor hace pattern matching sobre valores simbólicos exactos; un texto
 *     libre habría que interpretarlo, y ahí ya deja de ser un sistema experto
 *     clásico para ser otra cosa;
 *   - el vocabulario queda garantizado: es imposible producir un hecho que
 *     ninguna regla pueda reconocer.
 *
 * El formulario no sabe nada de reglas ni de inferencia. Solo traduce clics a
 * hechos y se los entrega al motor.
 */

import type { BaseConocimiento } from '../nucleo/baseConocimiento';
import { BaseHechos } from '../nucleo/baseHechos';
import { depurarIrrelevantes, preguntaAplica } from '../nucleo/relevancia';
import type { Pregunta } from '../nucleo/tipos';
import { el } from './dom';

export interface OpcionesFormulario {
  readonly kb: BaseConocimiento;
  readonly alDiagnosticar: (hechos: BaseHechos) => void;
  readonly alLimpiar: () => void;
}

/** Separa `"3. Energía y refrigeración"` en índice y nombre. */
function partirCategoria(categoria: string): { indice: string; nombre: string } {
  const coincidencia = /^(\d+)\.\s*(.+)$/.exec(categoria);
  if (!coincidencia) return { indice: '··', nombre: categoria };
  return { indice: coincidencia[1]!.padStart(2, '0'), nombre: coincidencia[2]! };
}

export class Formulario {
  readonly elemento: HTMLElement;

  /** preguntaId -> valores marcados. Única fuente de verdad del estado. */
  private readonly seleccion = new Map<string, Set<string>>();
  private readonly bloques = new Map<string, HTMLElement>();
  private readonly etapas = new Map<string, HTMLElement>();
  private readonly aviso: HTMLElement;
  private readonly estado: HTMLElement;
  private readonly formulario: HTMLFormElement;

  constructor(private readonly opciones: OpcionesFormulario) {
    this.estado = el('span', { clase: 'consola__estado' });
    this.aviso = el('p', { clase: 'pertinencia' });
    this.formulario = el('form', { clase: 'panel__cuerpo', attrs: { id: 'observacion', novalidate: '' } });
    this.elemento = this.construir();
    this.refrescarPertinencia();
    this.actualizarEstado();
  }

  // -- construcción ---------------------------------------------------------- //

  private construir(): HTMLElement {
    const { kb } = this.opciones;

    for (const categoria of kb.categorias()) {
      const { indice, nombre } = partirCategoria(categoria);
      const etapa = el('section', { clase: 'etapa' }, [
        el('div', { clase: 'etapa__cabecera' }, [
          el('span', { clase: 'etapa__indice', texto: indice }),
          el('span', { clase: 'etapa__nombre', texto: nombre }),
        ]),
      ]);

      for (const pregunta of kb.preguntasDe(categoria)) {
        const bloque = this.construirPregunta(pregunta);
        this.bloques.set(pregunta.id, bloque);
        etapa.append(bloque);
      }

      this.etapas.set(categoria, etapa);
      this.formulario.append(etapa);
    }

    this.formulario.addEventListener('submit', (evento) => {
      evento.preventDefault();
      this.diagnosticar();
    });

    const diagnosticar = el('button', {
      clase: 'boton boton--principal',
      texto: 'Diagnosticar',
      attrs: { type: 'submit', form: 'observacion' },
    });

    const limpiar = el('button', { clase: 'boton', texto: 'Limpiar', attrs: { type: 'button' } });
    limpiar.addEventListener('click', () => this.limpiar());

    this.formulario.prepend(this.aviso);

    return el('section', { clase: 'panel panel--entrada' }, [
      el('header', { clase: 'panel__cabecera' }, [
        el('span', { clase: 'panel__indice', texto: '01' }),
        el('h2', { clase: 'panel__titulo', texto: 'Observación' }),
        el('p', { clase: 'panel__nota', texto: 'Marcá solo lo que verificaste' }),
      ]),
      this.formulario,
      el('footer', { clase: 'consola' }, [diagnosticar, limpiar, this.estado]),
    ]);
  }

  private construirPregunta(pregunta: Pregunta): HTMLElement {
    const tipoControl = pregunta.tipo === 'multiple' ? 'checkbox' : 'radio';
    const opciones = el('div', { clase: 'opciones' });

    for (const opcion of pregunta.opciones) {
      const entrada = el('input', {
        attrs: { type: tipoControl, name: pregunta.id, value: opcion.valor },
      });
      entrada.addEventListener('click', () => this.alternar(pregunta, opcion.valor, entrada.checked));
      opciones.append(el('label', { clase: 'opcion' }, [entrada, el('span', { texto: opcion.etiqueta })]));
    }

    const marca =
      pregunta.tipo === 'multiple'
        ? el('span', { clase: 'pregunta__marca', texto: 'varias opciones' })
        : pregunta.obligatoria
          ? el('span', { clase: 'pregunta__marca pregunta__marca--obligatoria', texto: 'requerida' })
          : null;

    return el('fieldset', { clase: 'pregunta', dataset: { pregunta: pregunta.id } }, [
      el('div', { clase: 'pregunta__encabezado' }, [
        el('span', { clase: 'pregunta__texto', texto: pregunta.texto }),
        marca,
      ]),
      opciones,
    ]);
  }

  // -- estado ---------------------------------------------------------------- //

  private alternar(pregunta: Pregunta, valor: string, marcado: boolean): void {
    let valores = this.seleccion.get(pregunta.id);
    if (!valores) {
      valores = new Set<string>();
      this.seleccion.set(pregunta.id, valores);
    }

    if (pregunta.tipo === 'unica') {
      // Volver a hacer clic sobre la opción ya elegida la desmarca. Un radio
      // nativo no permite regresar a "sin responder", y acá eso importa: no
      // observar algo no es lo mismo que observarlo normal.
      const yaEstaba = valores.has(valor);
      valores.clear();
      if (!yaEstaba) valores.add(valor);
    } else if (marcado) {
      const opcion = pregunta.opciones.find((o) => o.valor === valor);
      if (opcion?.exclusiva) {
        valores.clear();
      } else {
        for (const exclusiva of pregunta.opciones.filter((o) => o.exclusiva)) {
          valores.delete(exclusiva.valor);
        }
      }
      valores.add(valor);
    } else {
      valores.delete(valor);
    }

    this.sincronizar(pregunta);
    this.limpiarAviso(pregunta.id);
    this.refrescarPertinencia();
    this.actualizarEstado();
  }

  /**
   * Revelado progresivo: muestra solo las preguntas que vienen al caso según lo
   * ya marcado, y borra las respuestas que dejaron de aplicar.
   *
   * Ese borrado no es cosmético. Si alguien marca "arranca normal", responde lo
   * de la red y después corrige a "no enciende", esa respuesta quedaría
   * afirmando un hecho sobre un equipo muerto y el motor razonaría sobre una
   * contradicción sin enterarse.
   */
  private refrescarPertinencia(): void {
    const descartadas = depurarIrrelevantes(this.opciones.kb.preguntas, this.seleccion);
    for (const preguntaId of descartadas) {
      const pregunta = this.opciones.kb.pregunta(preguntaId);
      if (pregunta) this.sincronizar(pregunta);
    }

    const hechos = this.construirHechos();
    const conocidas = new Set(
      [...this.seleccion].filter(([, valores]) => valores.size > 0).map(([id]) => id),
    );

    let ocultas = 0;
    const visiblesPorEtapa = new Map<string, number>();

    for (const pregunta of this.opciones.kb.preguntas) {
      const aplica = preguntaAplica(pregunta, hechos, conocidas);
      const bloque = this.bloques.get(pregunta.id);
      if (bloque) bloque.hidden = !aplica;
      if (!aplica) ocultas += 1;
      visiblesPorEtapa.set(
        pregunta.categoria,
        (visiblesPorEtapa.get(pregunta.categoria) ?? 0) + (aplica ? 1 : 0),
      );
    }

    for (const [categoria, etapa] of this.etapas) {
      etapa.hidden = (visiblesPorEtapa.get(categoria) ?? 0) === 0;
    }

    this.aviso.hidden = ocultas === 0;
    this.aviso.textContent =
      ocultas === 1
        ? '1 pregunta oculta: no viene al caso con lo que observaste.'
        : `${ocultas} preguntas ocultas: no vienen al caso con lo que observaste.`;
  }

  /** Refleja el estado interno en los controles del DOM. */
  private sincronizar(pregunta: Pregunta): void {
    const valores = this.seleccion.get(pregunta.id) ?? new Set<string>();
    const entradas = this.formulario.querySelectorAll<HTMLInputElement>(`input[name="${pregunta.id}"]`);
    for (const entrada of entradas) {
      entrada.checked = valores.has(entrada.value);
    }
  }

  private actualizarEstado(): void {
    let total = 0;
    for (const valores of this.seleccion.values()) total += valores.size;
    this.estado.textContent =
      total === 0 ? 'sin síntomas marcados' : `${total} ${total === 1 ? 'síntoma' : 'síntomas'} marcados`;
  }

  private limpiarAviso(preguntaId: string): void {
    const bloque = this.bloques.get(preguntaId);
    bloque?.classList.remove('pregunta--falta');
    bloque?.querySelector('.pregunta__aviso')?.remove();
  }

  // -- acciones -------------------------------------------------------------- //

  private diagnosticar(): void {
    const faltantes = this.opciones.kb.preguntas.filter(
      (p) => p.obligatoria && (this.seleccion.get(p.id)?.size ?? 0) === 0,
    );

    if (faltantes.length > 0) {
      for (const pregunta of faltantes) {
        const bloque = this.bloques.get(pregunta.id);
        if (!bloque) continue;
        bloque.classList.add('pregunta--falta');
        if (!bloque.querySelector('.pregunta__aviso')) {
          bloque.append(
            el('p', {
              clase: 'pregunta__aviso',
              texto: 'Elegí una opción: el razonamiento arranca desde esta observación.',
            }),
          );
        }
      }
      this.bloques.get(faltantes[0]!.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    this.opciones.alDiagnosticar(this.construirHechos());
  }

  /** Traduce las selecciones a hechos con certeza total: el técnico los observó. */
  construirHechos(): BaseHechos {
    const hechos = new BaseHechos();
    for (const [preguntaId, valores] of this.seleccion) {
      for (const valor of valores) {
        hechos.afirmar(preguntaId, valor, 1);
      }
    }
    return hechos;
  }

  limpiar(): void {
    this.seleccion.clear();
    for (const entrada of this.formulario.querySelectorAll<HTMLInputElement>('input')) {
      entrada.checked = false;
    }
    for (const preguntaId of this.bloques.keys()) {
      this.limpiarAviso(preguntaId);
    }
    this.refrescarPertinencia();
    this.actualizarEstado();
    this.opciones.alLimpiar();
  }
}
