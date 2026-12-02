// Added by uomure: DS Bot's shape ids, titles and names to uomure's cast creatures.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CAST_ART, SEED_CHECK } from '../src/client/cast-art.js'
import { CAST_PICKER, CHIEF_CREATURE, SHAPE_CREATURES, castMarkup, creatureForText, creatureOf, roleCreature, seedOf, startCreature, variantOf } from '../src/client/cast.js'
import { CHARACTERS, DEFAULT_SHAPES, MAIN_LOOK, SHAPE_ALIASES, hasShape, lookOf } from '../src/client/characters.js'

test('every DS Bot shape id, legacy shape and alias maps to one creature of the cast, and Chief is the fish', () => {
  const ids = [...Object.keys(CHARACTERS), ...Object.keys(SHAPE_ALIASES)]
  assert.deepEqual(ids.filter(id => !Object.hasOwn(SHAPE_CREATURES, id)), [])
  for (const id of ids) assert.ok(CAST_PICKER.includes(creatureOf(id)), id)
  // An alias is drawn as what DS Bot drew it as.
  for (const [alias, target] of Object.entries(SHAPE_ALIASES)) assert.equal(creatureOf(alias), creatureOf(target), alias)
  assert.equal(creatureOf(MAIN_LOOK.shape), CHIEF_CREATURE)
  assert.equal(CHIEF_CREATURE, 'uo')
  // DS Bot's defaults for Bots with no look of their own cover every creature but the fish.
  assert.deepEqual(new Set(DEFAULT_SHAPES.map(creatureOf)), new Set(CAST_PICKER.filter(id => id !== 'uo')))
  // Creature ids are themselves; any other id (a plugin's shape) gets a creature, always the same.
  for (const id of CAST_PICKER) assert.equal(creatureOf(id), id)
  for (const id of ['fox', 'custom-shape', '', undefined]) {
    assert.ok(CAST_PICKER.includes(creatureOf(id)))
    assert.equal(creatureOf(id), creatureOf(id))
    assert.notEqual(creatureOf(id), 'uo')
  }
  assert.ok(!CAST_PICKER.includes('vendor'))
  assert.equal(CAST_PICKER.length, 15)
})

test('every creature has its art at both weights and in every eye state, in each wobble', () => {
  for (const id of CAST_PICKER) {
    const art = CAST_ART[id]
    assert.match(art.wash, /^#[0-9a-f]{6}$/)
    for (const variant of art.variants) {
      for (const weight of ['regular', 'small']) assert.deepEqual(Object.keys(variant.eyes[weight]).sort(), ['asleep', 'blocked', 'done', 'idle', 'waiting', 'working'])
    }
    assert.match(castMarkup(id, { variant: art.variants.length - 1, size: 22 }), /stroke="var\(--bt-ink\)"/)
  }
})

test('a Bot\'s wobble comes from its id through the engine\'s seedOf', () => {
  for (const [id, seed] of Object.entries(SEED_CHECK)) assert.equal(seedOf(id), seed, id)
  assert.equal(variantOf('b-1'), variantOf('b-1'))
  assert.equal(variantOf(undefined), 0)
  assert.ok(new Set(Array.from({ length: 40 }, (_, index) => variantOf(`bot-${index}`))).size > 1)
})

test('a title or department that names a team function picks its creature', () => {
  const cases = {
    Finance: 'daruma', 'Legal Counsel': 'scroll', Procurement: 'bag', 'Security lead': 'shield', Engineering: 'gear', 'Software engineer': 'gear',
    Sales: 'megaphone', HR: 'onigiri', 'Human Resources': 'onigiri', Research: 'flask', 'R&D': 'flask', 'Quality assurance': 'magnifier', QA: 'magnifier',
    Ops: 'box', Logistics: 'box', IT: 'monitor', Facilities: 'house', Executive: 'fan', 'Plant Ops': 'helmet', 'Finance Ops': 'daruma',
  }
  for (const [text, creature] of Object.entries(cases)) assert.equal(creatureForText(text), creature, text)
  for (const text of ['Design', 'Writer', 'New Bot', 'Fix it', 'Collab', '']) assert.equal(creatureForText(text), undefined, text)
  // The title wins over the name.
  assert.equal(roleCreature({ role: 'Legal', name: 'Finance Fred' }), 'scroll')
  assert.equal(roleCreature({ name: 'Finance Fred' }), 'daruma')
  // With nothing named, a new Bot's start is fixed by its name, and is never Chief's fish.
  assert.equal(startCreature({ name: 'Design' }), startCreature({ name: 'Design' }))
  assert.notEqual(startCreature({ name: 'Design' }), 'uo')
  assert.equal(startCreature({ name: 'Finance' }), 'daruma')
})

test('a stored look keeps its shape; a Bot with none takes its title\'s creature, else its id\'s', () => {
  assert.equal(lookOf({ id: 'b1', role: 'Legal', avatar: { shape: 'moon' } }).shape, 'moon')
  assert.equal(lookOf({ id: 'b1', avatar: { shape: 'daruma' } }).shape, 'daruma')
  assert.equal(hasShape('daruma'), true)
  assert.equal(lookOf({ id: 'b1', role: 'Legal' }).shape, 'scroll')
  assert.equal(lookOf({ id: 'b1', name: 'Procurement' }).shape, 'bag')
  assert.equal(lookOf({ id: 'b1', name: 'Writer' }).shape, lookOf({ id: 'b1', name: 'Writer' }).shape)
  assert.ok(DEFAULT_SHAPES.includes(lookOf({ id: 'b1', name: 'Writer' }).shape))
})
