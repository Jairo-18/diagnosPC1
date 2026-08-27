/**
 * Tipos del dominio del sistema experto.
 *
 * Modelan el vocabulario del experto humano, no el de la interfaz:
 * preguntas, reglas, hechos, certezas y diagnósticos.
 */

export type TipoPregunta = 'unica' | 'multiple';
export type Operador = 'es' | 'no_es' | 'en';
export type TipoConclusion = 'hecho' | 'diagnostico';
export type Severidad = 'baja' | 'media' | 'alta' | 'critica';

export interface Opcion {
  readonly valor: string;
  readonly etiqueta: string;
  /** Si se marca, deselecciona al resto (típico de "Ninguno" / "No aplica"). */
  readonly exclusiva: boolean;
}

/** Un atributo observable que el técnico puede reportar desde la interfaz. */
export interface Pregunta {
  readonly id: string;
  readonly texto: string;
  readonly categoria: string;
  readonly tipo: TipoPregunta;
  readonly obligatoria: boolean;
  /** Observación barata de tamizaje: la usa la fase inicial del modo híbrido. */
  readonly triage: boolean;
  /**
   * Cuánto le cuesta al técnico conseguir el dato: 1 barato, 2 requiere
   * atención o herramienta, 3 requiere abrir el gabinete. El motor regresivo
   * lo usa para preferir preguntas baratas cuando dos discriminan parecido.
   */
  readonly costo: number;
  /**
   * Precondiciones de pertinencia: la pregunta solo tiene sentido si todas se
   * cumplen. Vacío = siempre aplica.
   *
   * Ojo con la semántica, que NO es la de las condiciones de una regla: acá se
   * exige que el atributo del que depende ya se CONOZCA. Mientras no se sepa,
   * la pregunta no aplica todavía. Eso ordena el interrogatorio solo: no se
   * puede preguntar por el sistema operativo antes de saber si el equipo prende.
   */
  readonly aplicaSi: readonly Condicion[];
  readonly opciones: readonly Opcion[];
}

/** Una premisa: `atributo <operador> valor`. */
export interface Condicion {
  readonly atributo: string;
  readonly operador: Operador;
  readonly valores: readonly string[];
}

/** La parte ENTONCES de una regla. */
export interface Conclusion {
  readonly tipo: TipoConclusion;
  readonly atributo: string;
  readonly valor: string;
}

/** SI <condiciones> ENTONCES <conclusion> con certeza <cf>. */
export interface Regla {
  readonly id: string;
  readonly descripcion: string;
  readonly condiciones: readonly Condicion[];
  readonly conclusion: Conclusion;
  readonly cf: number;
}

/** Una falla del catálogo, con su plan de acción. */
export interface Diagnostico {
  readonly id: string;
  readonly nombre: string;
  readonly descripcion: string;
  readonly severidad: Severidad;
  readonly acciones: readonly string[];
}

export interface MetaBase {
  readonly nombre: string;
  readonly dominio: string;
  readonly version: string;
  readonly experto: string;
  readonly descripcion: string;
}
