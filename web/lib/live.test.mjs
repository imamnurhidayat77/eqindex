
test('moveAmong: fixed rows keep their place while the others trade places', async () => {
  const { moveAmong } = await import('./live.mjs');
  const rows = ['a', 'b', 'c', 'd', 'e'];
  const fixed = (r) => r === 'a' || r === 'c';
  assert.deepEqual(moveAmong(rows, 3, 1, fixed), ['a', 'd', 'c', 'b', 'e']);
  assert.deepEqual(moveAmong(rows, 1, 4, fixed), ['a', 'd', 'c', 'e', 'b']);
  assert.deepEqual(moveAmong(rows, 1, 0, fixed), rows);
  assert.deepEqual(moveAmong(rows, 0, 3, fixed), rows);
});
