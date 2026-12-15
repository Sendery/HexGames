import type { GameRule, RuleCategory } from '../types';

export const PYRATS_CATEGORIES: RuleCategory[] = [
  { id: 'pyrats-movement', name: 'Movimiento' },
  { id: 'pyrats-combat', name: 'Combate' },
  { id: 'pyrats-exploration', name: 'Exploración y botín' },
  { id: 'pyrats-progression', name: 'Experiencia' },
  { id: 'pyrats-table', name: 'Turnos y escenas' },
];

export const PYRATS_RULES: GameRule[] = [
  ['movement', 'Un paso por turno', 'La ficha activa puede avanzar una vez por turno, a un hexágono vecino libre. Una puerta cerrada bloquea el paso. Moverse no gasta la acción de la ficha.'],
  ['combat', 'Atacar a un rival', 'Usa el dado de tu ficha (D6 o D8) contra un rival activo en un hexágono vecino. Un 4 o más quita 1 PV. A 0 PV queda fuera de combate. Solo puedes atacar o interactuar una vez por turno.'],
  ['exploration', 'Puertas, cofres y escondites', 'Interactúa con tu casilla o una vecina. Para forzar una puerta, un 4 o más quita 1 punto de resistencia. Abrir un cofre no requiere tirada. Para descubrir un escondite, necesitas 4 o más. Incluso si fallas, gastas tu acción.'],
  ['exploration', 'Recoger el botín', 'Tras abrir el cofre o descubrir el escondite, recoger su contenido requiere otra acción. El máster también puede conceder objetos directamente.'],
  ['progression', 'Experiencia por hitos (propuesta)', 'El máster puede anotar 1 PX por hito: resolver un acertijo, ayudar a la tripulación o recuperar un tesoro. No hace falta combatir para ganar experiencia. Anota los PX en el acta: el motor aún no los suma ni sube niveles automáticamente.'],
  ['table', 'Turno de ficha y fase de historia', 'El turno indica qué ficha puede actuar. Cambiar de fase es una decisión separada del máster. Antes de avanzar de fase, podéis reuniros o compartir lo que descubrió cada grupo.'],
  ['exploration', 'Explorar sin revelar de más', 'Al mover un héroe se registra su casilla como explorada. El máster también puede descubrir una casilla. Las notas privadas y las pistas de fases futuras no son parte del reglamento público.'],
].map(([category, name, description], i) => ({
  id: 'pyrats-rule-' + (i + 1), name, description, categoryIds: ['pyrats-' + category],
  examples: [], images: [], isActive: true,
}));
