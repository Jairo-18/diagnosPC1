/**
 * BASE DE CONOCIMIENTO
 * ====================
 *
 * Componente 1 de 4 del sistema experto.
 *
 * Carga y valida el conocimiento del experto humano desde `knowledge_base.json`.
 * Este módulo es DECLARATIVO y PASIVO: describe qué se sabe del dominio
 * (preguntas, reglas, diagnósticos). No decide nada, no razona.
 *
 * Quien razona es el motor de inferencia. Esa separación es la razón de ser de
 * un sistema experto: el conocimiento puede crecer y cambiar sin tocar código.
 */

import type {
  Condicion,
  Diagnostico,
  MetaBase,
  Opcion,
  Operador,
  Pregunta,
  Regla,
  Severidad,
  TipoConclusion,
  TipoPregunta,
} from './tipos';

const OPERADORES_VALIDOS: readonly Operador[] = ['es', 'no_es', 'en'];
const TIPOS_PREGUNTA: readonly TipoPregunta[] = ['unica', 'multiple'];
const TIPOS_CONCLUSION: readonly TipoConclusion[] = ['hecho', 'diagnostico'];
const SEVERIDADES: readonly Severidad[] = ['baja', 'media', 'alta', 'critica'];

export class ErrorBaseConocimiento extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'ErrorBaseConocimiento';
  }
}

export class BaseConocimiento {
  private readonly preguntasPorId: ReadonlyMap<string, Pregunta>;
  private readonly reglasPorId: ReadonlyMap<string, Regla>;

  constructor(
    readonly meta: MetaBase,
    readonly preguntas: readonly Pregunta[],
    readonly reglas: readonly Regla[],
    readonly diagnosticos: ReadonlyMap<string, Diagnostico>,
    readonly hechosDerivados: ReadonlyMap<string, string>,
  ) {
    this.preguntasPorId = new Map(preguntas.map((p) => [p.id, p]));
    this.reglasPorId = new Map(reglas.map((r) => [r.id, r]));
  }

  // -- acceso -------------------------------------------------------------- //

  pregunta(id: string): Pregunta | undefined {
    return this.preguntasPorId.get(id);
  }

  regla(id: string): Regla | undefined {
    return this.reglasPorId.get(id);
  }

  /** Categorías en el orden en que aparecen en la base. */
  categorias(): readonly string[] {
    const vistas: string[] = [];
    for (const pregunta of this.preguntas) {
      if (!vistas.includes(pregunta.categoria)) vistas.push(pregunta.categoria);
    }
    return vistas;
  }

  preguntasDe(categoria: string): readonly Pregunta[] {
    return this.preguntas.filter((p) => p.categoria === categoria);
  }

  reglasQueConcluyen(atributo: string, valor: string): readonly Regla[] {
    return this.reglas.filter(
      (r) => r.conclusion.atributo === atributo && r.conclusion.valor === valor,
    );
  }

  /** Texto legible para un hecho `atributo = valor`. */
  etiqueta(atributo: string, valor: string): string {
    const opcion = this.preguntasPorId.get(atributo)?.opciones.find((o) => o.valor === valor);
    if (opcion) return opcion.etiqueta;
    if (atributo === 'sintoma') {
      const derivado = this.hechosDerivados.get(valor);
      if (derivado) return derivado;
    }
    if (atributo === 'falla') {
      const diagnostico = this.diagnosticos.get(valor);
      if (diagnostico) return diagnostico.nombre;
    }
    return `${atributo} = ${valor}`;
  }

  // -- validación ---------------------------------------------------------- //

  /**
   * Verifica la integridad referencial de la base.
   *
   * Sin esto, un typo en el valor de una condición produce una regla que jamás
   * dispara: el sistema falla en silencio y sigue dando respuestas, solo que
   * incompletas. Es el peor modo de fallo de un sistema basado en reglas.
   */
  validar(): void {
    const errores: string[] = [];

    // Universo de valores que cada atributo puede tomar: los que ofrecen las
    // preguntas, más los que producen las conclusiones de otras reglas.
    const valoresValidos = new Map<string, Set<string>>();
    for (const pregunta of this.preguntas) {
      valoresValidos.set(pregunta.id, new Set(pregunta.opciones.map((o) => o.valor)));
    }
    for (const regla of this.reglas) {
      const { atributo, valor } = regla.conclusion;
      let conjunto = valoresValidos.get(atributo);
      if (!conjunto) {
        conjunto = new Set();
        valoresValidos.set(atributo, conjunto);
      }
      conjunto.add(valor);
    }

    for (const regla of this.reglas) {
      for (const condicion of regla.condiciones) {
        const posibles = valoresValidos.get(condicion.atributo);
        if (!posibles) {
          errores.push(
            `${regla.id}: el atributo "${condicion.atributo}" no proviene de ninguna ` +
              `pregunta ni de la conclusión de otra regla`,
          );
          continue;
        }
        for (const valor of condicion.valores) {
          if (!posibles.has(valor)) {
            errores.push(
              `${regla.id}: el valor "${valor}" no es posible para el atributo ` +
                `"${condicion.atributo}"`,
            );
          }
        }
      }

      if (regla.conclusion.tipo === 'diagnostico' && !this.diagnosticos.has(regla.conclusion.valor)) {
        errores.push(
          `${regla.id}: concluye el diagnóstico "${regla.conclusion.valor}", que no está ` +
            `en el catálogo`,
        );
      }

      if (
        regla.conclusion.tipo === 'hecho' &&
        regla.conclusion.atributo === 'sintoma' &&
        !this.hechosDerivados.has(regla.conclusion.valor)
      ) {
        errores.push(
          `${regla.id}: deduce el síntoma "${regla.conclusion.valor}", que no está descrito ` +
            `en "hechos_derivados"`,
        );
      }
    }

    // Diagnósticos inalcanzables: están en el catálogo pero ninguna regla con
    // CF positivo puede llegar a concluirlos. Es conocimiento muerto.
    const alcanzables = new Set(
      this.reglas.filter((r) => r.conclusion.tipo === 'diagnostico' && r.cf > 0).map((r) => r.conclusion.valor),
    );
    for (const id of this.diagnosticos.keys()) {
      if (!alcanzables.has(id)) {
        errores.push(
          `El diagnóstico "${id}" es inalcanzable: ninguna regla con CF positivo lo concluye`,
        );
      }
    }

    errores.push(...this.validarPrecondiciones(valoresValidos));

    if (errores.length > 0) {
      throw new ErrorBaseConocimiento(
        `Base de conocimiento inconsistente:\n  - ${errores.join('\n  - ')}`,
      );
    }
  }

  /**
   * Las precondiciones solo pueden depender de OTRAS preguntas, nunca de hechos
   * deducidos: se evalúan antes de razonar. Y no pueden formar ciclos, porque
   * dos preguntas que se esperan mutuamente no se hacen nunca: la consulta
   * quedaría trabada sin que nada avise.
   */
  private validarPrecondiciones(valoresValidos: ReadonlyMap<string, Set<string>>): string[] {
    const errores: string[] = [];

    for (const pregunta of this.preguntas) {
      for (const condicion of pregunta.aplicaSi) {
        const dependencia = this.preguntasPorId.get(condicion.atributo);
        if (!dependencia) {
          errores.push(
            `Pregunta "${pregunta.id}": su precondición depende de "${condicion.atributo}", ` +
              `que no es otra pregunta`,
          );
          continue;
        }
        if (dependencia.id === pregunta.id) {
          errores.push(`Pregunta "${pregunta.id}": su precondición depende de sí misma`);
        }
        const posibles = valoresValidos.get(condicion.atributo);
        for (const valor of condicion.valores) {
          if (!posibles?.has(valor)) {
            errores.push(
              `Pregunta "${pregunta.id}": la precondición usa el valor "${valor}", que no ` +
                `existe en "${condicion.atributo}"`,
            );
          }
        }
      }
    }

    const ciclo = this.buscarCicloDePrecondiciones();
    if (ciclo) {
      errores.push(`Ciclo de precondiciones: ${ciclo.join(' → ')}. Esas preguntas nunca se harían`);
    }

    return errores;
  }

  private buscarCicloDePrecondiciones(): string[] | null {
    const estado = new Map<string, 'visitando' | 'listo'>();
    const camino: string[] = [];

    const bajar = (id: string): string[] | null => {
      if (estado.get(id) === 'listo') return null;
      if (estado.get(id) === 'visitando') return [...camino.slice(camino.indexOf(id)), id];

      estado.set(id, 'visitando');
      camino.push(id);

      for (const condicion of this.preguntasPorId.get(id)?.aplicaSi ?? []) {
        if (!this.preguntasPorId.has(condicion.atributo)) continue;
        const encontrado = bajar(condicion.atributo);
        if (encontrado) return encontrado;
      }

      camino.pop();
      estado.set(id, 'listo');
      return null;
    };

    for (const pregunta of this.preguntas) {
      const encontrado = bajar(pregunta.id);
      if (encontrado) return encontrado;
    }
    return null;
  }
}

// --------------------------------------------------------------------------- //
// Carga                                                                        //
// --------------------------------------------------------------------------- //

export function cargarBaseConocimiento(datos: unknown): BaseConocimiento {
  const raiz = comoObjeto(datos, 'la raíz del archivo');

  const kb = new BaseConocimiento(
    parsearMeta(raiz['meta']),
    parsearPreguntas(raiz['preguntas']),
    parsearReglas(raiz['reglas']),
    parsearDiagnosticos(raiz['diagnosticos']),
    parsearHechosDerivados(raiz['hechos_derivados']),
  );
  kb.validar();
  return kb;
}

function parsearMeta(datos: unknown): MetaBase {
  const crudo = datos === undefined ? {} : comoObjeto(datos, 'meta');
  return {
    nombre: textoOpcional(crudo['nombre']) ?? 'Sistema experto',
    dominio: textoOpcional(crudo['dominio']) ?? '',
    version: textoOpcional(crudo['version']) ?? '0.0.0',
    experto: textoOpcional(crudo['experto']) ?? '',
    descripcion: textoOpcional(crudo['descripcion']) ?? '',
  };
}

function parsearPreguntas(datos: unknown): readonly Pregunta[] {
  const lista = comoLista(datos, 'preguntas');
  const preguntas: Pregunta[] = [];
  const idsVistos = new Set<string>();

  lista.forEach((elemento, indice) => {
    const crudo = comoObjeto(elemento, `preguntas[${indice}]`);
    const id = comoTexto(crudo['id'], `preguntas[${indice}].id`);
    if (idsVistos.has(id)) throw new ErrorBaseConocimiento(`Pregunta duplicada: "${id}"`);
    idsVistos.add(id);

    const tipo = comoTexto(crudo['tipo'] ?? 'unica', `Pregunta "${id}": tipo`) as TipoPregunta;
    if (!TIPOS_PREGUNTA.includes(tipo)) {
      throw new ErrorBaseConocimiento(
        `Pregunta "${id}": tipo "${tipo}" inválido (esperado ${TIPOS_PREGUNTA.join(' | ')})`,
      );
    }

    const opcionesCrudas = comoLista(crudo['opciones'], `Pregunta "${id}": opciones`);
    if (opcionesCrudas.length === 0) {
      throw new ErrorBaseConocimiento(`Pregunta "${id}": no tiene opciones`);
    }

    const valoresVistos = new Set<string>();
    const opciones: Opcion[] = opcionesCrudas.map((opcionCruda, indiceOpcion) => {
      const opcion = comoObjeto(opcionCruda, `Pregunta "${id}": opciones[${indiceOpcion}]`);
      const valor = comoTexto(opcion['valor'], `Pregunta "${id}": opciones[${indiceOpcion}].valor`);
      if (valoresVistos.has(valor)) {
        throw new ErrorBaseConocimiento(`Pregunta "${id}": opción duplicada "${valor}"`);
      }
      valoresVistos.add(valor);
      return {
        valor,
        etiqueta: comoTexto(opcion['etiqueta'], `Pregunta "${id}": etiqueta de "${valor}"`),
        exclusiva: opcion['exclusiva'] === true,
      };
    });

    preguntas.push({
      id,
      texto: comoTexto(crudo['texto'], `Pregunta "${id}": texto`),
      categoria: textoOpcional(crudo['categoria']) ?? 'General',
      tipo,
      obligatoria: crudo['obligatoria'] === true,
      triage: crudo['triage'] === true,
      costo: typeof crudo['costo'] === 'number' && crudo['costo'] > 0 ? crudo['costo'] : 1,
      aplicaSi: parsearCondiciones(crudo['aplica_si'] ?? [], `Pregunta "${id}": aplica_si`),
      opciones,
    });
  });

  return preguntas;
}

function parsearReglas(datos: unknown): readonly Regla[] {
  const lista = comoLista(datos, 'reglas');
  const reglas: Regla[] = [];
  const idsVistos = new Set<string>();

  lista.forEach((elemento, indice) => {
    const crudo = comoObjeto(elemento, `reglas[${indice}]`);
    const id = comoTexto(crudo['id'], `reglas[${indice}].id`);
    if (idsVistos.has(id)) throw new ErrorBaseConocimiento(`Regla duplicada: "${id}"`);
    idsVistos.add(id);

    const cf = comoNumero(crudo['cf'] ?? 1, `Regla "${id}": cf`);
    if (cf < -1 || cf > 1) {
      throw new ErrorBaseConocimiento(`Regla "${id}": el CF debe estar entre -1 y 1, se recibió ${cf}`);
    }

    const condicionesCrudas = comoLista(crudo['condiciones'], `Regla "${id}": condiciones`);
    if (condicionesCrudas.length === 0) {
      throw new ErrorBaseConocimiento(`Regla "${id}": no tiene condiciones`);
    }

    const condiciones = parsearCondiciones(condicionesCrudas, `Regla "${id}": condiciones`);

    const conclusionCruda = comoObjeto(crudo['conclusion'], `Regla "${id}": conclusion`);
    const tipoConclusion = comoTexto(
      conclusionCruda['tipo'] ?? 'hecho',
      `Regla "${id}": conclusion.tipo`,
    ) as TipoConclusion;
    if (!TIPOS_CONCLUSION.includes(tipoConclusion)) {
      throw new ErrorBaseConocimiento(
        `Regla "${id}": tipo de conclusión "${tipoConclusion}" inválido`,
      );
    }

    reglas.push({
      id,
      descripcion: textoOpcional(crudo['descripcion']) ?? '',
      condiciones,
      conclusion: {
        tipo: tipoConclusion,
        atributo: comoTexto(conclusionCruda['atributo'], `Regla "${id}": conclusion.atributo`),
        valor: comoTexto(conclusionCruda['valor'], `Regla "${id}": conclusion.valor`),
      },
      cf,
    });
  });

  return reglas;
}

/** Parsea una lista de condiciones. La comparten las reglas y las precondiciones. */
function parsearCondiciones(datos: unknown, ubicacionBase: string): readonly Condicion[] {
  const lista = comoLista(datos, ubicacionBase);

  return lista.map((cruda, indice) => {
    const ubicacion = `${ubicacionBase}[${indice}]`;
    const condicion = comoObjeto(cruda, ubicacion);
    const operador = comoTexto(condicion['operador'] ?? 'es', `${ubicacion}.operador`) as Operador;
    if (!OPERADORES_VALIDOS.includes(operador)) {
      throw new ErrorBaseConocimiento(
        `${ubicacion}: operador "${operador}" inválido (esperado ${OPERADORES_VALIDOS.join(' | ')})`,
      );
    }

    const valorCrudo = condicion['valor'];
    if (operador === 'en') {
      if (!Array.isArray(valorCrudo)) {
        throw new ErrorBaseConocimiento(`${ubicacion}: el operador "en" requiere una lista de valores`);
      }
      return {
        atributo: comoTexto(condicion['atributo'], `${ubicacion}.atributo`),
        operador,
        valores: valorCrudo.map((v, i) => comoTexto(v, `${ubicacion}.valor[${i}]`)),
      };
    }

    if (Array.isArray(valorCrudo)) {
      throw new ErrorBaseConocimiento(`${ubicacion}: el operador "${operador}" no admite listas`);
    }
    return {
      atributo: comoTexto(condicion['atributo'], `${ubicacion}.atributo`),
      operador,
      valores: [comoTexto(valorCrudo, `${ubicacion}.valor`)],
    };
  });
}

function parsearDiagnosticos(datos: unknown): ReadonlyMap<string, Diagnostico> {
  const crudo = comoObjeto(datos, 'diagnosticos');
  const diagnosticos = new Map<string, Diagnostico>();

  for (const [id, valor] of Object.entries(crudo)) {
    const cuerpo = comoObjeto(valor, `diagnosticos.${id}`);
    const severidad = (textoOpcional(cuerpo['severidad']) ?? 'media') as Severidad;
    if (!SEVERIDADES.includes(severidad)) {
      throw new ErrorBaseConocimiento(
        `Diagnóstico "${id}": severidad "${severidad}" inválida (esperado ${SEVERIDADES.join(' | ')})`,
      );
    }
    const acciones = comoLista(cuerpo['acciones'] ?? [], `diagnosticos.${id}.acciones`);
    diagnosticos.set(id, {
      id,
      nombre: comoTexto(cuerpo['nombre'], `diagnosticos.${id}.nombre`),
      descripcion: textoOpcional(cuerpo['descripcion']) ?? '',
      severidad,
      acciones: acciones.map((a, i) => comoTexto(a, `diagnosticos.${id}.acciones[${i}]`)),
    });
  }

  return diagnosticos;
}

function parsearHechosDerivados(datos: unknown): ReadonlyMap<string, string> {
  if (datos === undefined) return new Map();
  const crudo = comoObjeto(datos, 'hechos_derivados');
  return new Map(
    Object.entries(crudo).map(([clave, valor]) => [
      clave,
      comoTexto(valor, `hechos_derivados.${clave}`),
    ]),
  );
}

// -- utilidades de validación estructural ----------------------------------- //

function comoObjeto(valor: unknown, ubicacion: string): Record<string, unknown> {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) {
    throw new ErrorBaseConocimiento(`Se esperaba un objeto en ${ubicacion}`);
  }
  return valor as Record<string, unknown>;
}

function comoLista(valor: unknown, ubicacion: string): unknown[] {
  if (!Array.isArray(valor)) {
    throw new ErrorBaseConocimiento(`Se esperaba una lista en ${ubicacion}`);
  }
  return valor;
}

function comoTexto(valor: unknown, ubicacion: string): string {
  if (typeof valor !== 'string' || valor.length === 0) {
    throw new ErrorBaseConocimiento(`Se esperaba un texto no vacío en ${ubicacion}`);
  }
  return valor;
}

function comoNumero(valor: unknown, ubicacion: string): number {
  if (typeof valor !== 'number' || Number.isNaN(valor)) {
    throw new ErrorBaseConocimiento(`Se esperaba un número en ${ubicacion}`);
  }
  return valor;
}

function textoOpcional(valor: unknown): string | undefined {
  return typeof valor === 'string' && valor.length > 0 ? valor : undefined;
}
