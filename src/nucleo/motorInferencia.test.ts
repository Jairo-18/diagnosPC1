/**
 * Pruebas del motor de inferencia.
 *
 * Corren contra la BASE DE CONOCIMIENTO REAL, no contra mocks. Un sistema
 * experto se rompe por dos lados: por el motor y por el conocimiento. Probar
 * el motor con reglas de juguete deja el segundo lado sin cubrir.
 */

import { describe, expect, it } from 'vitest';

import datosCrudos from '../../knowledge_base.json';
import { BaseConocimiento, cargarBaseConocimiento, ErrorBaseConocimiento } from './baseConocimiento';
import { BaseHechos, combinarCf } from './baseHechos';
import { MotorInferencia } from './motorInferencia';

const kb: BaseConocimiento = cargarBaseConocimiento(datosCrudos as unknown);
const motor = new MotorInferencia(kb);

function conSintomas(observaciones: ReadonlyArray<[string, string]>): BaseHechos {
  const hechos = new BaseHechos();
  for (const [atributo, valor] of observaciones) hechos.afirmar(atributo, valor, 1);
  return hechos;
}

// --------------------------------------------------------------------------- //

describe('base de conocimiento', () => {
  it('carga y valida el archivo real sin errores de integridad', () => {
    expect(kb.reglas.length).toBeGreaterThan(0);
    expect(kb.preguntas.length).toBeGreaterThan(0);
    expect(kb.diagnosticos.size).toBeGreaterThan(0);
  });

  it('rechaza una regla que apunta a un valor inexistente', () => {
    const rota = {
      preguntas: [
        {
          id: 'arranque',
          texto: '¿Enciende?',
          tipo: 'unica',
          opciones: [{ valor: 'no_enciende', etiqueta: 'No enciende' }],
        },
      ],
      diagnosticos: { fuente: { nombre: 'Fuente dañada' } },
      reglas: [
        {
          id: 'R01',
          condiciones: [{ atributo: 'arranque', operador: 'es', valor: 'typo_inexistente' }],
          conclusion: { tipo: 'diagnostico', atributo: 'falla', valor: 'fuente' },
          cf: 0.9,
        },
      ],
    };
    expect(() => cargarBaseConocimiento(rota)).toThrow(ErrorBaseConocimiento);
  });

  it('rechaza una regla que concluye un diagnóstico fuera del catálogo', () => {
    const rota = {
      preguntas: [
        {
          id: 'arranque',
          texto: '¿Enciende?',
          tipo: 'unica',
          opciones: [{ valor: 'no_enciende', etiqueta: 'No enciende' }],
        },
      ],
      diagnosticos: { fuente: { nombre: 'Fuente dañada' } },
      reglas: [
        {
          id: 'R01',
          condiciones: [{ atributo: 'arranque', operador: 'es', valor: 'no_enciende' }],
          conclusion: { tipo: 'diagnostico', atributo: 'falla', valor: 'fuente' },
          cf: 0.9,
        },
        {
          id: 'R02',
          condiciones: [{ atributo: 'arranque', operador: 'es', valor: 'no_enciende' }],
          conclusion: { tipo: 'diagnostico', atributo: 'falla', valor: 'no_existe' },
          cf: 0.5,
        },
      ],
    };
    expect(() => cargarBaseConocimiento(rota)).toThrow(/no está en el catálogo/);
  });

  it('rechaza un CF fuera del rango [-1, 1]', () => {
    const rota = {
      preguntas: [
        {
          id: 'arranque',
          texto: '¿Enciende?',
          tipo: 'unica',
          opciones: [{ valor: 'no_enciende', etiqueta: 'No enciende' }],
        },
      ],
      diagnosticos: { fuente: { nombre: 'Fuente dañada' } },
      reglas: [
        {
          id: 'R01',
          condiciones: [{ atributo: 'arranque', operador: 'es', valor: 'no_enciende' }],
          conclusion: { tipo: 'diagnostico', atributo: 'falla', valor: 'fuente' },
          cf: 1.4,
        },
      ],
    };
    expect(() => cargarBaseConocimiento(rota)).toThrow(/entre -1 y 1/);
  });
});

// --------------------------------------------------------------------------- //

describe('factores de certeza', () => {
  it('dos evidencias a favor se refuerzan sin superar 1', () => {
    expect(combinarCf(0.8, 0.6)).toBeCloseTo(0.92, 5);
    expect(combinarCf(0.99, 0.99)).toBeLessThanOrEqual(1);
  });

  it('dos evidencias en contra se refuerzan sin bajar de -1', () => {
    expect(combinarCf(-0.8, -0.6)).toBeCloseTo(-0.92, 5);
    expect(combinarCf(-0.99, -0.99)).toBeGreaterThanOrEqual(-1);
  });

  it('evidencia a favor y en contra se cancelan', () => {
    expect(combinarCf(0.7, -0.7)).toBeCloseTo(0, 5);
  });

  it('es conmutativa: el orden de la evidencia no cambia el resultado', () => {
    expect(combinarCf(0.4, 0.75)).toBeCloseTo(combinarCf(0.75, 0.4), 10);
    expect(combinarCf(0.6, -0.3)).toBeCloseTo(combinarCf(-0.3, 0.6), 10);
  });
});

// --------------------------------------------------------------------------- //

describe('encadenamiento hacia adelante', () => {
  it('encadena reglas: deduce un síntoma intermedio y lo usa para concluir la falla', () => {
    const resultado = motor.inferir(
      conSintomas([
        ['arranque', 'no_enciende'],
        ['ventiladores', 'no_giran'],
        ['led_placa', 'apagado'],
      ]),
    );

    // R01 deduce el síntoma intermedio, que nadie observó nunca de forma directa.
    expect(resultado.hechos.cf('sintoma', 'sin_alimentacion')).toBeGreaterThan(0.9);
    expect(resultado.hechos.fueObservado('sintoma', 'sin_alimentacion')).toBe(false);

    // R03 lo consume y concluye la falla. Eso es encadenamiento, no una tabla.
    expect(resultado.diagnosticos[0]?.diagnostico.id).toBe('fuente_poder');
    expect(resultado.ciclos).toBeGreaterThan(1);
  });

  it('llega al punto fijo y no razona de más', () => {
    const resultado = motor.inferir(conSintomas([['arranque', 'arranca_normal']]));
    expect(resultado.ciclos).toBeLessThan(25);
  });

  it('el mismo caso produce siempre el mismo resultado', () => {
    const observaciones: ReadonlyArray<[string, string]> = [
      ['arranque', 'enciende_sin_video'],
      ['beeps', 'beeps_cortos_repetidos'],
      ['cambio_reciente', 'movimiento_golpe'],
    ];
    const a = motor.inferir(conSintomas(observaciones));
    const b = motor.inferir(conSintomas(observaciones));

    expect(a.diagnosticos.map((d) => [d.diagnostico.id, d.cf])).toEqual(
      b.diagnosticos.map((d) => [d.diagnostico.id, d.cf]),
    );
  });

  it('no muta la base de hechos que recibe', () => {
    const hechos = conSintomas([['arranque', 'no_enciende']]);
    const antes = hechos.tamano;
    motor.inferir(hechos);
    expect(hechos.tamano).toBe(antes);
  });
});

// --------------------------------------------------------------------------- //

describe('casos de diagnóstico', () => {
  it('beeps cortos repetidos tras un golpe apuntan a RAM mal asentada', () => {
    const resultado = motor.inferir(
      conSintomas([
        ['arranque', 'enciende_sin_video'],
        ['beeps', 'beeps_cortos_repetidos'],
        ['cambio_reciente', 'movimiento_golpe'],
      ]),
    );
    expect(resultado.diagnosticos[0]?.diagnostico.id).toBe('ram_mal_asentada');
  });

  it('clics metálicos repetitivos apuntan a falla mecánica del disco', () => {
    const resultado = motor.inferir(
      conSintomas([
        ['arranque', 'arranca_normal'],
        ['ruidos', 'clic_repetitivo'],
        ['sintomas_so', 'error_boot_device'],
      ]),
    );
    expect(resultado.diagnosticos[0]?.diagnostico.id).toBe('disco_mecanico');
    expect(resultado.diagnosticos[0]?.diagnostico.severidad).toBe('critica');
  });

  it('apagado con equipo muy caliente apunta a disipación, no a la fuente', () => {
    const resultado = motor.inferir(
      conSintomas([
        ['arranque', 'enciende_y_apaga'],
        ['temperatura', 'muy_caliente'],
        ['ventiladores', 'giran_alta_velocidad'],
      ]),
    );
    expect(resultado.diagnosticos[0]?.diagnostico.id).toBe('disipacion_polvo');
  });

  it('dos evidencias sobre la misma falla la refuerzan por encima de cada regla sola', () => {
    const sinRefuerzo = motor.inferir(
      conSintomas([
        ['arranque', 'no_enciende'],
        ['ventiladores', 'no_giran'],
        ['led_placa', 'apagado'],
      ]),
    );
    const conRefuerzo = motor.inferir(
      conSintomas([
        ['arranque', 'no_enciende'],
        ['ventiladores', 'no_giran'],
        ['led_placa', 'apagado'],
        ['cambio_reciente', 'corte_energia'],
      ]),
    );

    const cfSolo = sinRefuerzo.diagnosticos.find((d) => d.diagnostico.id === 'fuente_poder')?.cf ?? 0;
    const cfDoble = conRefuerzo.diagnosticos.find((d) => d.diagnostico.id === 'fuente_poder')?.cf ?? 0;
    expect(cfDoble).toBeGreaterThan(cfSolo);
    expect(cfDoble).toBeLessThanOrEqual(1);
  });

  it('la evidencia en contra baja la certeza de una hipótesis incompatible', () => {
    const resultado = motor.inferir(
      conSintomas([
        ['arranque', 'arranca_normal'],
        ['red', 'sin_conexion'],
      ]),
    );
    // R46 aporta CF negativo: si el equipo arranca, la fuente no está muerta.
    expect(resultado.hechos.cf('falla', 'fuente_poder')).toBeLessThan(0);
    expect(resultado.diagnosticos.some((d) => d.diagnostico.id === 'fuente_poder')).toBe(false);
    expect(resultado.diagnosticos[0]?.diagnostico.id).toBe('red_adaptador');
  });

  it('sin observaciones no concluye nada', () => {
    const resultado = motor.inferir(new BaseHechos());
    expect(resultado.diagnosticos).toHaveLength(0);
    expect(resultado.traza).toHaveLength(0);
  });
});

// --------------------------------------------------------------------------- //

describe('explicación', () => {
  it('reconstruye la cadena completa hasta los hechos observados', () => {
    const resultado = motor.inferir(
      conSintomas([
        ['arranque', 'no_enciende'],
        ['ventiladores', 'no_giran'],
        ['led_placa', 'apagado'],
      ]),
    );

    const arbol = motor.explicar(resultado, 'falla', 'fuente_poder');
    expect(arbol).not.toBeNull();

    const soporte = arbol!.soportes.find((s) => s.reglaId === 'R03');
    expect(soporte).toBeDefined();

    // La premisa de R03 es un hecho DEDUCIDO, así que trae su propio subárbol.
    const premisa = soporte!.premisas[0]!;
    expect(premisa.origen).toBe('deducido');
    expect(premisa.subarbol).not.toBeNull();

    // Y ese subárbol termina en las tres observaciones del técnico.
    const hojas = premisa.subarbol!.soportes[0]!.premisas;
    expect(hojas).toHaveLength(3);
    expect(hojas.every((p) => p.origen === 'observado')).toBe(true);
  });

  it('devuelve null para un hecho que nunca se dedujo', () => {
    const resultado = motor.inferir(conSintomas([['arranque', 'arranca_normal']]));
    expect(motor.explicar(resultado, 'falla', 'disco_mecanico')).toBeNull();
  });
});
