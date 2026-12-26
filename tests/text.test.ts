import * as assert from "node:assert/strict";
import {
  applyLineEdit, buildDocEdit, buildReplaceEdit, declarationTop, dedent, extractCode,
  findDocAbove, findPyDocstring, identOf, indentBlock, signatureLine, splitAnswer, isTestSymbol, isFunctionLikeDecl,
} from "../src/text"

// --- PHP: docblock com o nome do método dentro do exemplo, como no print
const php = [
  'class Funcoes',                                   // 0
  '{',                                               // 1
  '    /**',                                         // 2
  '     * Converte para centavos.',                  // 3
  '     * @example Funcoes::toCents(1.5);',          // 4
  '     */',                                         // 5
  '    public static function toCents(float $v): int', // 6
  '    {',                                           // 7
  '        return (int) round($v * 100);',           // 8
  '    }',                                           // 9
  '}',                                               // 10
];
// provedor que inclui o docblock no range e põe a selection no docblock
assert.equal(signatureLine(php, 2, 9, 2, 'toCents'), 6);
assert.equal(signatureLine(php, 2, 9, 6, 'toCents'), 6);
assert.equal(declarationTop(php, 6), 6);
assert.deepEqual(findDocAbove(php, 6), { start: 2, end: 5 });

// doc: substitui o docblock existente
const docEdit = buildDocEdit(php, 6, 6, 9, 'php', '/**\n * Novo.\n */');
assert.deepEqual(docEdit, { start: 2, end: 5, text: '    /**\n     * Novo.\n     */' });
assert.deepEqual(applyLineEdit(php, docEdit).slice(0, 6), ['class Funcoes', '{', '    /**', '     * Novo.', '     */', '    public static function toCents(float $v): int']);

// replace: preserva docblock (fica fora do range) e reindenta
const rep = buildReplaceEdit(php, 6, 9, 'public static function toCents(float $v): int\n{\n    return (int) round($v * 100);\n}');
assert.equal(rep.start, 6);
assert.ok(applyLineEdit(php, rep).join('\n').includes('     * Converte para centavos.'));
assert.equal(applyLineEdit(php, rep)[6], '    public static function toCents(float $v): int');

// --- C#: atributo entre docblock e assinatura; /// docs
const cs = [
  '    /// <summary>x</summary>',  // 0
  '    [Fact]',                    // 1
  '    public void Foo()',         // 2
  '    {',                         // 3
  '    }',                         // 4
];
assert.equal(declarationTop(cs, 2), 1);
assert.deepEqual(findDocAbove(cs, 1), { start: 0, end: 0 });
const none = ['class A {', '    void M()', '    {', '    }', '}'];
assert.deepEqual(buildDocEdit(none, 1, 1, 3, 'csharp', '/// <summary>m</summary>'), { start: 1, end: 0, text: '    /// <summary>m</summary>' });

// --- Python
const py = ['def f(a,', '      b):', '    """Antiga."""', '    return a', ''];
const info = findPyDocstring(py, 0, 3);
assert.equal(info.sigEnd, 1);
assert.deepEqual(info.doc, { start: 2, end: 2 });
assert.deepEqual(buildDocEdit(py, 0, 0, 3, 'python', '"""Nova."""'), { start: 2, end: 2, text: '    """Nova."""' });
const py2 = ['def g():', '    return 1'];
assert.deepEqual(buildDocEdit(py2, 0, 0, 1, 'python', '"""G."""'), { start: 1, end: 0, text: '    """G."""' });

// --- utilidades
assert.equal(extractCode('Claro!\n```php\n<?php\necho 1;\n```\nfim'), '<?php\necho 1;');
assert.equal(extractCode('```ts\nlet a = 1;\n'), 'let a = 1;');
assert.equal(extractCode('sem cerca'), 'sem cerca');
assert.equal(dedent('    a\n      b\n\n    c'), 'a\n  b\n\nc');
assert.equal(indentBlock('a\n\nb', '  '), '  a\n\n  b');
assert.equal(identOf('toCents(float) : int'), 'toCents');
const sa = splitAnswer('```php\nfoo();\n```\n- mudou X\n- mudou Y');
assert.equal(sa.code, 'foo();');
assert.equal(sa.explanation, '- mudou X\n- mudou Y');
assert.deepEqual(splitAnswer('só texto'), { code: '', explanation: 'só texto' });
assert.equal(splitAnswer('Segue:\n```ts\nlet a;\n').code, 'let a;');
assert.equal(isTestSymbol(['    /**', '     * @test', '     */', '    public function toCents()'], 3, 3, 'toCents'), true);
assert.equal(isTestSymbol(['    #[Test]', '    public function foo()'], 0, 1, 'foo'), true);
assert.equal(isTestSymbol(['    [Fact]', '    public void Foo()'], 0, 1, 'Foo'), true);
assert.equal(isTestSymbol(['    public function toCents()'], 0, 0, 'toCents'), false);
assert.equal(isTestSymbol(['    public function testToCents()'], 0, 0, 'testToCents'), true);
assert.equal(isTestSymbol(['class VendaDetailTest'], 0, 0, 'VendaDetailTest'), true);
assert.equal(isTestSymbol(['class Funcoes'], 0, 0, 'Funcoes'), false);
assert.equal(isTestSymbol(['function contest()'], 0, 0, 'contest'), false);
assert.equal(isTestSymbol(['    /** Docs */', '    public function run()'], 0, 1, 'run'), false);
assert.equal(isFunctionLikeDecl(['export const To = {', '  dictionary<T>(j: T) {', '    return j;', '  },', '};'], 0, 4), false);
assert.equal(isFunctionLikeDecl(['const config = {', '  a: () => 1,', '};'], 0, 2), false);
assert.equal(isFunctionLikeDecl(['export const fn = (a: number) => {', '  return a;', '};'], 0, 2), true);
assert.equal(isFunctionLikeDecl(['export const fn = async (', '  a: number,', '  b: number', ') => {', '  return a + b;', '};'], 0, 5), true);
assert.equal(isFunctionLikeDecl(['  foo: (x) => {', '    return x;', '  },'], 0, 2), true);
assert.equal(isFunctionLikeDecl(['const f = function (a) {', '  return a;', '};'], 0, 2), true);
assert.equal(isFunctionLikeDecl(['const url = "x";'], 0, 0), false);
console.log('text.test: OK');
