/**
 * MOTOR DE INFERENCIA REGRESIVO
 * =============================
 *
 * Segunda estrategia de razonamiento, independiente de `motorInferencia.ts`.
 * Ninguno de los dos conoce al otro: comparten la base de conocimiento y la
 * base de hechos, nada más.
 *
 * Estrategia: ENCADENAMIENTO HACIA ATRÁS (backward chaining), guiado por metas.
 *
 *   Progresivo:  "tengo estos hechos, ¿a dónde llego?"
 *   Regresivo:   "sospecho esta falla, ¿qué necesito saber para probarla?"
 *
 * El motor arma un árbol Y/O desde el objetivo hacia abajo:
 *
 *     META: falla = fuente_poder
 *       └─ R03 exige: sintoma = sin_alimentacion    ← derivable, se baja un nivel
 *            └─ R01 exige: arranque                 ← preguntable ⇒ SE PREGUNTA
 *                          ventiladores             ← preguntable ⇒ SE PREGUNTA
 *                          led_placa                ← preguntable ⇒ SE PREGUNTA
 *
 * La frontera de un objetivo es el conjunto de atributos preguntables que
 * todavía podrían cambiar su certeza. Frontera vacía = objetivo agotado: ya no
 * hay nada que averiguar sobre él, para bien o para mal.
 *
 * MUNDO ABIERTO, CON UNA SALVEDAD
 * -------------------------------
 * Un atributo que nunca se preguntó es DESCONOCIDO, no falso: sus reglas
 * quedan en suspenso y su atributo entra en la frontera. Pero una vez que se
 * preguntó, lo que el técnico no eligió se toma como falso, y eso incluye el
 * "no lo sé": si el dato no se puede conseguir, las reglas que dependen de él
 * no van a poder dispararse nunca en esta consulta. Cerrar el mundo recién
 * después de preguntar es lo que permite terminar.
 */

import type { BaseConocimiento } from './baseConocimiento';
import type { BaseHechos } from './baseHechos';
import { combinarCf } from './baseHechos';
import { UMBRAL_ACTIVACION, UMBRAL_REPORTE } from './motorInferencia';
import { preguntaAplica } from './relevancia';
import type { Condicion, Diagnostico, Pregunta, Regla } from './tipos';

/** Certeza a partir de la cual se considera que ya no vale la pena seguir preguntando. */
export const UMBRAL_CONFIANZA = 0.85;

/** Ventaja mínima del líder sobre el segundo para cerrar la consulta. */
export const MARGEN_DECISION = 0.2;

/** Lo que se sabe en un momento dado de la consulta. */
export interface Conocimiento {
  /** Solo hechos observados. Lo derivado lo calcula este motor bajo demanda. */
  readonly hechos: BaseHechos;
  /** Atributos ya preguntados, incluidos los respondidos con "no lo sé". */
  readonly respondidas: ReadonlySet<string>;
}

export interface Objetivo {
  /** Certeza alcanzable con lo que se sabe hoy. */
  readonly cf: number;
  /** Atributos preguntables que todavía podrían moverla. */
  readonly frontera: ReadonlySet<string>;
}

export type EstadoHipotesis = 'confirmada' | 'en-juego' | 'descartada';

export interface Hipotesis {
  readonly diagnostico: Diagnostico;
  readonly cf: number;
  readonly porcentaje: number;
  readonly frontera: readonly string[];
  readonly estado: EstadoHipotesis;
}

export interface Candidata {
  readonly pregunta: Pregunta;
  readonly puntaje: number;
  /** Hipótesis vivas que dependen de esta pregunta. Es el "por qué te pregunto esto". */
  readonly sirveA: readonly Diagnostico[];
}

type Evaluacion =
  | { readonly estado: 'satisfecha'; readonly cf: number }
  | { readonly estado: 'refutada' }
  | { readonly estado: 'desconocida'; readonly frontera: ReadonlySet<string> };

interface Antecedente {
  readonly viable: boolean;
  readonly cf: number;
  readonly frontera: ReadonlySet<string>;
}

const VACIO: ReadonlySet<string> = new Set();

export interface OpcionesRegresivo {
  readonly umbralActivacion?: number;
  readonly umbralReporte?: number;
  readonly umbralConfianza?: number;
  readonly margenDecision?: number;
}

export class MotorRegresivo {
  private readonly umbralActivacion: number;
  private readonly umbralReporte: number;
  readonly umbralConfianza: number;
  readonly margenDecision: number;

  constructor(
    private readonly kb: BaseConocimiento,
    opciones: OpcionesRegresivo = {},
  ) {
    this.umbralActivacion = opciones.umbralActivacion ?? UMBRAL_ACTIVACION;
    this.umbralReporte = opciones.umbralReporte ?? UMBRAL_REPORTE;
    this.umbralConfianza = opciones.umbralConfianza ?? UMBRAL_CONFIANZA;
    this.margenDecision = opciones.margenDecision ?? MARGEN_DECISION;
  }

  // -- prueba de objetivos --------------------------------------------------- //

  /**
   * Intenta probar `atributo = valor` con lo que se sabe, y reporta qué haría
   * falta averiguar para mover el resultado.
   */
  evaluar(atributo: string, valor: string, conocimiento: Conocimiento): Objetivo {
    return this.probar(atributo, valor, conocimiento, new Set());
  }

  private probar(
    atributo: string,
    valor: string,
    conocimiento: Conocimiento,
    enCurso: Set<string>,
  ): Objetivo {
    const clave = `${atributo}=${valor}`;

    // Corte de recursión: una meta que depende de sí misma no aporta nada nuevo.
    if (enCurso.has(clave)) return { cf: 0, frontera: VACIO };
    enCurso.add(clave);

    let cf = 0;
    const frontera = new Set<string>();

    for (const regla of this.kb.reglasQueConcluyen(atributo, valor)) {
      const antecedente = this.evaluarAntecedente(regla, conocimiento, enCurso);
      if (!antecedente.viable) continue;

      for (const pendiente of antecedente.frontera) frontera.add(pendiente);

      // Solo suma certeza si TODAS sus premisas ya están satisfechas.
      if (antecedente.frontera.size === 0 && antecedente.cf >= this.umbralActivacion) {
        cf = combinarCf(cf, regla.cf * antecedente.cf);
      }
    }

    enCurso.delete(clave);
    return { cf, frontera };
  }

  private evaluarAntecedente(
    regla: Regla,
    conocimiento: Conocimiento,
    enCurso: Set<string>,
  ): Antecedente {
    let cfMinimo = 1;
    const frontera = new Set<string>();

    for (const condicion of regla.condiciones) {
      const evaluacion = this.evaluarCondicion(condicion, conocimiento, enCurso);

      // Una sola premisa refutada mata la regla entera: es una conjunción.
      if (evaluacion.estado === 'refutada') return { viable: false, cf: 0, frontera: VACIO };

      if (evaluacion.estado === 'desconocida') {
        for (const pendiente of evaluacion.frontera) frontera.add(pendiente);
        continue;
      }

      cfMinimo = Math.min(cfMinimo, evaluacion.cf);
    }

    return { viable: true, cf: cfMinimo, frontera };
  }

  private evaluarCondicion(
    condicion: Condicion,
    conocimiento: Conocimiento,
    enCurso: Set<string>,
  ): Evaluacion {
    const { atributo, operador, valores } = condicion;
    const preguntable = this.kb.pregunta(atributo) !== undefined;

    if (preguntable && !conocimiento.respondidas.has(atributo)) {
      return { estado: 'desconocida', frontera: new Set([atributo]) };
    }

    if (operador === 'no_es') {
      const cf = this.certeza(atributo, valores[0] as string, conocimiento, enCurso, preguntable);
      if (cf.cf >= this.umbralActivacion) return { estado: 'refutada' };
      if (cf.frontera.size > 0) return { estado: 'desconocida', frontera: cf.frontera };
      return { estado: 'satisfecha', cf: 1 - Math.max(0, cf.cf) };
    }

    // `es` y `en` comparten forma: el mejor valor de la lista gana.
    let mejorCf = 0;
    const frontera = new Set<string>();
    for (const valor of valores) {
      const resultado = this.certeza(atributo, valor, conocimiento, enCurso, preguntable);
      if (resultado.cf > mejorCf) mejorCf = resultado.cf;
      for (const pendiente of resultado.frontera) frontera.add(pendiente);
    }

    if (mejorCf >= this.umbralActivacion) return { estado: 'satisfecha', cf: mejorCf };
    if (frontera.size > 0) return { estado: 'desconocida', frontera };
    return { estado: 'refutada' };
  }

  private certeza(
    atributo: string,
    valor: string,
    conocimiento: Conocimiento,
    enCurso: Set<string>,
    preguntable: boolean,
  ): Objetivo {
    // Atributo preguntable ya respondido: el mundo se cierra sobre él.
    if (preguntable) return { cf: conocimiento.hechos.cf(atributo, valor), frontera: VACIO };
    return this.probar(atributo, valor, conocimiento, enCurso);
  }

  // -- agenda de hipótesis ---------------------------------------------------- //

  /** Estado de todas las fallas del catálogo frente al conocimiento actual. */
  hipotesis(conocimiento: Conocimiento): readonly Hipotesis[] {
    const evaluadas: Hipotesis[] = [];

    for (const diagnostico of this.kb.diagnosticos.values()) {
      const objetivo = this.evaluar('falla', diagnostico.id, conocimiento);

      // Solo cuenta como frontera lo que REALMENTE se puede llegar a preguntar.
      // Un dato pendiente cuya pregunta ya no viene al caso es inalcanzable, y
      // dejarlo en la frontera mantendría viva una hipótesis que en los hechos
      // está muerta.
      const frontera = [...objetivo.frontera]
        .filter((atributo) => {
          const pregunta = this.kb.pregunta(atributo);
          return pregunta !== undefined && preguntaAplica(pregunta, conocimiento.hechos, conocimiento.respondidas);
        })
        .sort();

      evaluadas.push({
        diagnostico,
        cf: objetivo.cf,
        porcentaje: Math.round(Math.max(0, objetivo.cf) * 100),
        frontera,
        estado: this.clasificar({ cf: objetivo.cf, frontera: new Set(frontera) }),
      });
    }

    return evaluadas.sort(
      (a, b) => b.cf - a.cf || b.frontera.length - a.frontera.length || a.diagnostico.id.localeCompare(b.diagnostico.id),
    );
  }

  private clasificar(objetivo: Objetivo): EstadoHipotesis {
    if (objetivo.cf >= this.umbralConfianza) return 'confirmada';
    if (objetivo.frontera.size === 0 && objetivo.cf < this.umbralReporte) return 'descartada';
    return 'en-juego';
  }

  // -- selección de la próxima pregunta --------------------------------------- //

  /**
   * Elige qué preguntar ahora.
   *
   * La heurística es de DISCRIMINACIÓN, ponderada por costo: gana la pregunta
   * que más hipótesis vivas puede mover, dando más peso a las que ya tienen
   * apoyo parcial, y dividiendo por lo que le cuesta al técnico conseguir el
   * dato. Preguntar mal no da un resultado incorrecto: da doce preguntas donde
   * alcanzaban cuatro.
   */
  siguientePregunta(conocimiento: Conocimiento): Candidata | null {
    const puntajes = new Map<string, { puntaje: number; sirveA: Diagnostico[] }>();

    for (const hipotesis of this.hipotesis(conocimiento)) {
      if (hipotesis.estado !== 'en-juego' || hipotesis.frontera.length === 0) continue;

      // Una hipótesis con apoyo parcial merece más atención que una sin nada.
      const peso = 1 + Math.max(0, hipotesis.cf) * 2;

      for (const atributo of hipotesis.frontera) {
        const entrada = puntajes.get(atributo);
        if (entrada) {
          entrada.puntaje += peso;
          entrada.sirveA.push(hipotesis.diagnostico);
        } else {
          puntajes.set(atributo, { puntaje: peso, sirveA: [hipotesis.diagnostico] });
        }
      }
    }

    let mejor: Candidata | null = null;

    // Se recorre en el orden de la base para que los empates sean estables.
    for (const pregunta of this.kb.preguntas) {
      if (conocimiento.respondidas.has(pregunta.id)) continue;
      // Aunque discrimine mucho, una pregunta que no viene al caso no se hace.
      if (!preguntaAplica(pregunta, conocimiento.hechos, conocimiento.respondidas)) continue;
      const entrada = puntajes.get(pregunta.id);
      if (!entrada) continue;

      const puntaje = entrada.puntaje / pregunta.costo;
      if (!mejor || puntaje > mejor.puntaje) {
        mejor = { pregunta, puntaje, sirveA: entrada.sirveA };
      }
    }

    return mejor;
  }

  /**
   * ¿Alcanza con lo que se sabe?
   *
   * El progresivo termina solo, en el punto fijo. El regresivo no tiene final
   * natural: hay que decirle explícitamente cuándo dejar de preguntar.
   */
  hayConfianzaSuficiente(hipotesis: readonly Hipotesis[]): boolean {
    const lider = hipotesis[0];
    if (!lider || lider.cf < this.umbralConfianza) return false;
    const segunda = hipotesis[1];
    return !segunda || lider.cf - segunda.cf >= this.margenDecision;
  }
}
