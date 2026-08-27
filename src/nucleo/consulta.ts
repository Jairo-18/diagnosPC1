/**
 * CONSULTA INTERACTIVA
 * ====================
 *
 * Máquina de estados que conduce una sesión de diagnóstico pregunta por
 * pregunta. Es la ESTRATEGIA DE CONTROL: decide qué preguntar, cuándo parar y
 * cómo cerrar. Los motores razonan; la consulta administra.
 *
 * Dos rutas, sobre la misma base de conocimiento:
 *
 *   REGRESIVA   Arranca sin ningún dato. Cada pregunta la elige el motor
 *               regresivo según las hipótesis que siguen vivas.
 *
 *   HÍBRIDA     Primero un tamizaje corto con las observaciones baratas
 *               (`triage` en la base) para acotar el espacio de hipótesis, y
 *               recién ahí pasa a regresiva sobre lo que sobrevivió. Es lo que
 *               hacen los sistemas reales: el tamizaje barato descarta mucho
 *               con poco, y la búsqueda dirigida se reserva para lo que queda.
 *
 * Al cerrar, la consulta corre el motor PROGRESIVO sobre los hechos reunidos.
 * No es redundancia: las dos rutas convergen en la misma presentación —traza,
 * árbol de explicación, ranking— y de paso queda demostrable que llegan a la
 * misma conclusión con menos preguntas.
 */

import type { BaseConocimiento } from './baseConocimiento';
import { BaseHechos } from './baseHechos';
import type { MotorInferencia, Resultado } from './motorInferencia';
import type { Candidata, Hipotesis, MotorRegresivo } from './motorRegresivo';
import { preguntaAplica } from './relevancia';
import type { Pregunta } from './tipos';

export type ModoConsulta = 'regresiva' | 'hibrida';

export type MotivoCierre = 'confianza' | 'sin-preguntas' | 'agotado';

export interface Respuesta {
  readonly pregunta: Pregunta;
  readonly valores: readonly string[];
  /** Etiquetas legibles de lo elegido; vacío cuando el técnico respondió "no lo sé". */
  readonly etiquetas: readonly string[];
  readonly fase: 'tamizaje' | 'dirigida';
}

interface Instantanea {
  readonly hechos: BaseHechos;
  readonly respondidas: Set<string>;
  readonly historial: Respuesta[];
  readonly indiceTriage: number;
}

export class Consulta {
  private hechos = new BaseHechos();
  private respondidas = new Set<string>();
  private historial: Respuesta[] = [];
  private indiceTriage = 0;
  private pila: Instantanea[] = [];

  private readonly triage: readonly Pregunta[];

  constructor(
    private readonly kb: BaseConocimiento,
    private readonly regresivo: MotorRegresivo,
    private readonly progresivo: MotorInferencia,
    readonly modo: ModoConsulta,
  ) {
    this.triage = modo === 'hibrida' ? kb.preguntas.filter((p) => p.triage) : [];
  }

  // -- estado ----------------------------------------------------------------- //

  get conocimiento(): { hechos: BaseHechos; respondidas: ReadonlySet<string> } {
    return { hechos: this.hechos, respondidas: this.respondidas };
  }

  get respuestas(): readonly Respuesta[] {
    return this.historial;
  }

  get enTamizaje(): boolean {
    return this.indiceTamizajeVigente() < this.triage.length;
  }

  /**
   * Primera pregunta de tamizaje que todavía viene al caso.
   *
   * El tamizaje tiene orden fijo, pero sus preguntas también tienen
   * precondiciones: si el equipo no prende, la de la imagen se saltea sola.
   * No muta nada, así que se puede consultar sin efectos.
   */
  private indiceTamizajeVigente(): number {
    let indice = this.indiceTriage;
    while (indice < this.triage.length) {
      const pregunta = this.triage[indice];
      if (pregunta && preguntaAplica(pregunta, this.hechos, this.respondidas)) break;
      indice += 1;
    }
    return indice;
  }

  get puedeDeshacer(): boolean {
    return this.pila.length > 0;
  }

  hipotesis(): readonly Hipotesis[] {
    return this.regresivo.hipotesis(this.conocimiento);
  }

  /**
   * La pregunta que toca ahora, o `null` si la consulta terminó.
   *
   * Durante el tamizaje el orden lo fija la base; después lo elige el motor
   * regresivo. La candidata trae además a qué hipótesis sirve, que es lo que
   * permite mostrarle al técnico POR QUÉ se le pregunta esto y no otra cosa.
   */
  siguiente(): { pregunta: Pregunta; candidata: Candidata | null } | null {
    const indiceTamizaje = this.indiceTamizajeVigente();
    if (indiceTamizaje < this.triage.length) {
      const pregunta = this.triage[indiceTamizaje];
      if (pregunta) return { pregunta, candidata: null };
    }
    if (this.cerrar() !== null) return null;
    const candidata = this.regresivo.siguientePregunta(this.conocimiento);
    return candidata ? { pregunta: candidata.pregunta, candidata } : null;
  }

  /**
   * Motivo por el que la consulta terminó, o `null` si sigue abierta.
   *
   * Un encadenamiento regresivo no termina solo: hay que decirle explícitamente
   * cuándo dejar de preguntar. Se cierra por confianza suficiente, porque no
   * queda ninguna pregunta que pueda mover una hipótesis viva, o porque ya se
   * preguntó todo lo que la base sabe preguntar.
   */
  cerrar(): MotivoCierre | null {
    if (this.enTamizaje) return null;
    if (this.respondidas.size >= this.kb.preguntas.length) return 'agotado';
    if (this.regresivo.hayConfianzaSuficiente(this.hipotesis())) return 'confianza';
    if (this.regresivo.siguientePregunta(this.conocimiento) === null) return 'sin-preguntas';
    return null;
  }

  get terminada(): boolean {
    return this.cerrar() !== null;
  }

  // -- acciones ---------------------------------------------------------------- //

  /**
   * Registra la respuesta. Una lista vacía significa "no lo sé": el atributo
   * queda marcado como preguntado sin afirmar ningún hecho, así que las reglas
   * que dependían de él no van a poder dispararse en esta consulta.
   */
  responder(pregunta: Pregunta, valores: readonly string[]): void {
    this.guardarInstantanea();
    const eraTamizaje = this.triage[this.indiceTamizajeVigente()]?.id === pregunta.id;

    for (const valor of valores) this.hechos.afirmar(pregunta.id, valor, 1);
    this.respondidas.add(pregunta.id);

    this.historial.push({
      pregunta,
      valores: [...valores],
      etiquetas: valores.map((v) => this.kb.etiqueta(pregunta.id, v)),
      fase: eraTamizaje ? 'tamizaje' : 'dirigida',
    });

    const indiceTamizaje = this.indiceTamizajeVigente();
    if (this.triage[indiceTamizaje]?.id === pregunta.id) {
      this.indiceTriage = indiceTamizaje + 1;
    }
  }

  deshacer(): void {
    const anterior = this.pila.pop();
    if (!anterior) return;
    this.hechos = anterior.hechos;
    this.respondidas = anterior.respondidas;
    this.historial = anterior.historial;
    this.indiceTriage = anterior.indiceTriage;
  }

  reiniciar(): void {
    this.hechos = new BaseHechos();
    this.respondidas = new Set();
    this.historial = [];
    this.indiceTriage = 0;
    this.pila = [];
  }

  /** Cierre: el motor progresivo produce la lectura completa sobre lo reunido. */
  resultado(): Resultado {
    return this.progresivo.inferir(this.hechos);
  }

  private guardarInstantanea(): void {
    this.pila.push({
      hechos: this.hechos.clonar(),
      respondidas: new Set(this.respondidas),
      historial: [...this.historial],
      indiceTriage: this.indiceTriage,
    });
  }
}
