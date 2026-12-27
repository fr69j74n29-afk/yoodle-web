// "Help request to Dana" is what the sender reads; Dana reads "Help request from Mike" (js/core-ui.js askTitle)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const yd = load(['core-config.js', 'core-state.js', 'core-ui.js']);
yd['me={id:"me"},myProfileId="pid"'];
const t = (title, poster, other) => yd.askTitle(title, poster, other);

test('the sender keeps "to", the receiver reads "from"', () => {
  assert.equal(t('Help request to Dana', 'me', 'Dana'), 'Help request to Dana');
  assert.equal(t('Help request to Dana', 'pid', 'Dana'), 'Help request to Dana');
  assert.equal(t('Help request to Dana', 'mike', 'Mike'), 'Help request from Mike');
  assert.equal(t('Job request to Dana', 'mike', 'Mike'), 'Job request from Mike');
});
test('everything else stays as written', () => {
  assert.equal(t('Team request to Maple Street Snow', 'mike', 'Mike'), 'Team request to Maple Street Snow');
  assert.equal(t('Help me move a sofa', 'mike', 'Mike'), 'Help me move a sofa');
  assert.equal(t('Help request to Dana', 'mike', ''), 'Help request to Dana');
  assert.equal(t(null, 'mike', 'Mike'), null);
});
