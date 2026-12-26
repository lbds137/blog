import { describe, expect, it } from 'vitest';
import { type Block, type Tree, changes, merge, toBlocks, treeAt } from './model';

const p = (...c: Tree[]): Tree => ({ t: 'p', c });
const em = (text: string): Tree => ({ t: 'em', c: [text] });
const text = (trees: Tree[]): string =>
  trees.map((tree) => (typeof tree === 'string' ? tree : text(tree.c ?? []))).join('');

const merged = (a: Tree[], b: Tree[]) => merge(toBlocks(a), toBlocks(b));
const oldText = (blocks: Block[]) => treeAt(blocks, { t: -1, done: false });
const newText = (blocks: Block[]) => treeAt(blocks, { t: 0, done: true });

const one = p('The bell rings at seven every single morning.');
const two = p('Nobody on the lane owns a clock any more.');
const three = p('The baker, who has one, will not say.');
const list = (...items: Tree[][]): Tree => ({ t: 'ul', c: items.map((c) => ({ t: 'li', c })) });

describe('merging two versions', () => {
  it('leaves the blocks an edit does not touch alone', () => {
    const reworded = p('Nobody on the lane owns a watch any more.');
    expect(merged([one, two, three], [one, reworded, three]).map(changes)).toEqual([false, true, false]);
  });

  it('marks only the changed words', () => {
    const [block] = merged([p('a lane ', em('without'), ' any clock')], [p('a lane ', em('with'), ' any clock')]);
    if (block.kind !== 'leaf') throw new Error('not a paragraph');
    expect(block.units.filter((u) => u.state).map((u) => [u.state, u.text])).toEqual([
      [-1, 'without'],
      [1, 'with'],
    ]);
  });

  it('counts a change of formatting as a change of the word', () => {
    const [block] = merged([p('it rings twice a day')], [p('it rings ', em('twice'), ' a day')]);
    expect(changes(block)).toBe(true);
  });

  it('takes a paragraph put in between as new, and one taken out as gone', () => {
    expect(merged([one, three], [one, two, three]).map((b) => b.state)).toEqual([0, 1, 0]);
    expect(merged([one, two, three], [one, three]).map((b) => b.state)).toEqual([0, -1, 0]);
  });

  it('knows a paragraph that grew to several times its length', () => {
    const grown = p(`The bell rings at seven every single morning. ${'And then it rings again. '.repeat(12)}`);
    expect(merged([one], [grown]).map((b) => b.state)).toEqual([0]);
  });

  it('does not carry a lone common word through a rewritten sentence', () => {
    const [block] = merged(
      [p('Same start here: red green blue the violet orange yellow. Same end here too.')],
      [p('Same start here: one two three the four five six. Same end here too.')],
    );
    if (block.kind !== 'leaf') throw new Error('not a paragraph');
    expect(block.units.filter((u) => u.text === 'the ').map((u) => u.state)).toEqual([-1, 1]);
  });

  it.each<[string, Tree[], Tree[]]>([
    ['words added at the end', [p('It ends here.')], [p('It ends here. Or not.')]],
    ['words cut from the end', [p('It ends here. Or not.')], [p('It ends here.')]],
    ['a list item added', [list(['flour'])], [list(['flour'], ['one goat'])]],
    ['a list put inside an item', [list(['flour'])], [list(['flour', list(['white'])])]],
    ['a heading in place of a paragraph', [p('The bell')], [{ t: 'h2', a: { id: 'the-bell' }, c: ['The bell'] }]],
    ['two italics side by side', [p(em('one'), ' and')], [p(em('one'), em('two'))]],
    ['an empty paragraph and a rule', [one], [one, p(), { t: 'hr', c: [] }]],
    ['everything gone', [one, two], []],
  ])('reads as the old version before and is the new one after: %s', (_, a, b) => {
    const blocks = merged(a, b);
    const squeezed = (trees: Tree[]) => text(trees).replace(/\s+/g, ' ').trim();
    expect(squeezed(oldText(blocks))).toBe(squeezed(a));
    expect(newText(blocks)).toEqual(b);
  });
});

describe('a picture taken out, with old and new shown together', () => {
  it('says so in words', () => {
    const img: Tree = { t: 'img', a: { src: '/a.png' } };
    const blocks = merged([p('Look. ', img)], [p('Look.')]);
    expect(JSON.stringify(treeAt(blocks, { t: 0, done: false, marked: true }))).toContain('Picture removed');
  });

  it('adds no space to the removed text', () => {
    const blocks = merged([p('It ends here')], [p('It ends there')]);
    const [tree] = treeAt(blocks, { t: 0, done: false, marked: true });
    expect(JSON.stringify(tree)).toContain('{"t":"del","c":["here"]}');
  });
});
