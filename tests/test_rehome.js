/* Checks that arranged things follow a renamed or relinked folder. Run: node tests/test_rehome.js */
const assert = require('assert'), R = require('../web/rehome.js');
const m = { f: '~/Work/old', t: '~/Work/new', from: '/Users/x/Work/old', to: '/Users/x/Work/new' };
assert.equal(R.path('d:~/Work/old', m), 'd:~/Work/new');
assert.equal(R.path('dir:d:~/Work/old/in', m), 'dir:d:~/Work/new/in');
assert.equal(R.path('/Users/x/Work/old/in', m), '/Users/x/Work/new/in');
assert.equal(R.path('~/Work/older', m), '~/Work/older'); /* a neighbour whose name only begins the same */
const shared = { parent: { 'd:~/Work/old': 'd:~/Work' }, added: [] };
const state = { tree: shared, stars: { 'd:~/Work/old': 1, 'P:old': 1 }, projectProfile: { old: 'a' }, desk: { items: [{ ref: 'd:~/Work/old/in' }, { ref: 'P:old' }] }, drafts: { a: '~/Work/old' } };
R.all([state, shared], m);
assert.deepEqual(state.tree.parent, { 'd:~/Work/new': 'd:~/Work' });
assert.equal(state.desk.items[0].ref, 'd:~/Work/new/in');
assert.equal(state.drafts.a, '~/Work/old'); /* what you typed is left alone */
R.projects([state], [m], [{ name: 'new' }]);
assert.equal(state.desk.items[1].ref, 'P:new'); assert.deepEqual(state.projectProfile, { new: 'a' }); assert.equal(state.stars['P:new'], 1);
/* going inside itself must happen once, even where two names lead to the same thing */
const o = { parent: { a: '~/A/x' } }; R.all([{ tree: o }, o], { f: '~/A', t: '~/A/B', from: '/u/A', to: '/u/A/B' });
assert.equal(o.parent.a, '~/A/B/x');
console.log('ok');
