// tree-sitter-hcl 1.2.0's scanner, hand-compiled to scanner-VM bytecode. The
// upstream C appears beside its instruction sequences.
//
// State is a stack of contexts. Each is a ContextType and, for a heredoc, the
// identifier that closes it:
//
//   stack 0  one packed header per open context, oldest at the bottom:
//              bits 0-1   ContextType
//              bits 2-31  heredoc_identifier.len
//   stack 1  those identifiers' bytes, oldest context first, so the top of
//            the stack is the end of the newest identifier
//
// The identifier is a `char` string filled by `STRING_PUSH(identifier,
// lexer->lookahead)`, so each code point is truncated to its low 8 bits and,
// `char` being signed on every host the oracle runs on, sign-extended. The
// close compares `lexer->lookahead == expected_identifier.data[i]`, an int32
// against that signed char, so a byte >= 0x80 can never match. The port
// stores the same sign-extended value and compares the same way.
//
// Bounds. Upstream's serialize returns 0, which deserializes to an empty
// stack, once the stack passes CHAR_MAX (127) contexts, an identifier passes
// 127 bytes, or the buffer would pass 1024 bytes. The VM instead drops from
// the top of its deepest stack, and its stacks hold 256 entries. None of the
// three is reachable from the corpus; the deepest recorded state holds
// two contexts, a heredoc opened inside a quoted template.
//
// `skip_comment` is never called upstream, so it is not transcribed.
'use strict';
const fs = require('fs');
const path = require('path');
const { Asm } = require('../../spike/scanner-vm/asm.js');

const CTYPE = path.join(__dirname, '..', 'ctype', 'wctype.utf8.json');

// enum TokenType
const QUOTED_TEMPLATE_START = 0;
const QUOTED_TEMPLATE_END = 1;
const TEMPLATE_LITERAL_CHUNK = 2;
const TEMPLATE_INTERPOLATION_START = 3;
const TEMPLATE_INTERPOLATION_END = 4;
const TEMPLATE_DIRECTIVE_START = 5;
const TEMPLATE_DIRECTIVE_END = 6;
const HEREDOC_IDENTIFIER = 7;

// enum ContextType
const TEMPLATE_INTERPOLATION = 0;
const TEMPLATE_DIRECTIVE = 1;
const QUOTED_TEMPLATE = 2;
const HEREDOC_TEMPLATE = 3;

// Class table slots.
const C_SPACE = 0;                        // iswspace
const C_SPACE_NONL = 1;                   // iswspace && != '\n'
const C_IDENT = 2;                        // iswalnum || '_' || '-'
const C_XDIGIT = 3;                       // iswxdigit

// Stacks.
const S_CTX = 0;                          // persistent: packed headers
const S_CHARS = 1;                        // persistent: identifier bytes, flat

// Registers. All transient.
const R_NL = 0;                           // has_leading_whitespace_with_newline
const R_TOP = 1;                          // top context's type, -1 when empty
const R_T = 2;                            // scratch
const R_LEN = 3;                          // identifier length
const R_I = 4;                            // loop index
const R_LA = 5;                           // lookahead
const R_C = 6;                            // an identifier byte

const CH = (c) => c.codePointAt(0);
const one = (c) => [CH(c), CH(c)];

function union(...lists) {
  const pairs = [];
  for (const l of lists) for (let i = 0; i < l.length; i += 2) pairs.push([l[i], l[i + 1]]);
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = [];
  for (const [lo, hi] of pairs) {
    if (out.length && lo <= out[out.length - 1] + 1) {
      if (hi > out[out.length - 1]) out[out.length - 1] = hi;
    } else {
      out.push(lo, hi);
    }
  }
  return out;
}

function punch(ranges, holes) {
  const drop = new Set(holes);
  const out = [];
  const push = (lo, hi) => {
    if (lo > hi) return;
    if (out.length && lo <= out[out.length - 1] + 1) {
      if (hi > out[out.length - 1]) out[out.length - 1] = hi;
    } else {
      out.push(lo, hi);
    }
  };
  for (let i = 0; i < ranges.length; i += 2) {
    let lo = ranges[i];
    const hi = ranges[i + 1];
    for (let c = lo; c <= hi; c++) {
      if (drop.has(c)) {
        push(lo, c - 1);
        lo = c + 1;
      }
    }
    push(lo, hi);
  }
  return out;
}

function build() {
  const ctype = JSON.parse(fs.readFileSync(CTYPE, 'utf8')).classes;
  const a = new Asm();

  // in_context_type reads VEC_BACK; R_TOP caches its type for the whole scan,
  // refreshed after every push and pop. -1 matches no ContextType.
  a.label('entry');
  a.call('load_top');

  // bool has_leading_whitespace_with_newline = false;
  // while (iswspace(lexer->lookahead)) {
  //   if (lexer->lookahead == '\n') has_leading_whitespace_with_newline = true;
  //   skip(lexer);
  // }
  // if (lexer->lookahead == '\0') return false;
  a.label('ws').ifNClass(C_SPACE, 'ws_done');
  a.ifNChar(CH('\n'), 'ws_skip');
  a.const_(R_NL, 1);
  a.label('ws_skip').skip().jmp('ws');
  a.label('ws_done').ifChar(0, 'fail');

  // if (valid_symbols[QUOTED_TEMPLATE_START] && !in_quoted_context(scanner) &&
  //     lexer->lookahead == '"') {
  //   push QUOTED_TEMPLATE; return accept_and_advance(lexer, QUOTED_TEMPLATE_START);
  // }
  a.ifNValid(QUOTED_TEMPLATE_START, 'q_end');
  a.ifCmpI('eq', R_TOP, QUOTED_TEMPLATE, 'q_end');
  a.ifNChar(CH('"'), 'q_end');
  a.const_(R_T, QUOTED_TEMPLATE).push(S_CTX, R_T);
  a.advance().emit(QUOTED_TEMPLATE_START);

  // if (valid_symbols[QUOTED_TEMPLATE_END] && in_quoted_context(scanner) &&
  //     lexer->lookahead == '"') {
  //   VEC_POP(scanner->context_stack);
  //   return accept_and_advance(lexer, QUOTED_TEMPLATE_END);
  // }
  a.label('q_end').ifNValid(QUOTED_TEMPLATE_END, 'i_start');
  a.ifCmpI('ne', R_TOP, QUOTED_TEMPLATE, 'i_start');
  a.ifNChar(CH('"'), 'i_start');
  a.call('pop_ctx');
  a.advance().emit(QUOTED_TEMPLATE_END);

  // if (valid_symbols[TEMPLATE_INTERPOLATION_START] && valid_symbols[TEMPLATE_LITERAL_CHUNK] &&
  //     !in_interpolation_context(scanner) && lexer->lookahead == '$') {
  //   advance(lexer);
  //   if (lexer->lookahead == '{') {
  //     push TEMPLATE_INTERPOLATION;
  //     return accept_and_advance(lexer, TEMPLATE_INTERPOLATION_START);
  //   }
  //   if (lexer->lookahead == '$') {
  //     advance(lexer);
  //     if (lexer->lookahead == '{') return accept_and_advance(lexer, TEMPLATE_LITERAL_CHUNK);
  //   }
  //   return accept_inplace(lexer, TEMPLATE_LITERAL_CHUNK);
  // }
  a.label('i_start').ifNValid(TEMPLATE_INTERPOLATION_START, 'i_end');
  a.ifNValid(TEMPLATE_LITERAL_CHUNK, 'i_end');
  a.ifCmpI('eq', R_TOP, TEMPLATE_INTERPOLATION, 'i_end');
  a.ifNChar(CH('$'), 'i_end');
  a.advance().ifNChar(CH('{'), 'i_dollar');
  a.const_(R_T, TEMPLATE_INTERPOLATION).push(S_CTX, R_T);
  a.advance().emit(TEMPLATE_INTERPOLATION_START);
  a.label('i_dollar').ifNChar(CH('$'), 'chunk_here');
  a.advance().ifNChar(CH('{'), 'chunk_here');
  a.jmp('chunk_advance');

  // if (valid_symbols[TEMPLATE_INTERPOLATION_END] && in_interpolation_context(scanner) &&
  //     lexer->lookahead == '}') {
  //   VEC_POP(scanner->context_stack);
  //   return accept_and_advance(lexer, TEMPLATE_INTERPOLATION_END);
  // }
  a.label('i_end').ifNValid(TEMPLATE_INTERPOLATION_END, 'd_start');
  a.ifCmpI('ne', R_TOP, TEMPLATE_INTERPOLATION, 'd_start');
  a.ifNChar(CH('}'), 'd_start');
  a.call('pop_ctx');
  a.advance().emit(TEMPLATE_INTERPOLATION_END);

  // The directive arms are the interpolation arms with '%' for '$'.
  a.label('d_start').ifNValid(TEMPLATE_DIRECTIVE_START, 'd_end');
  a.ifNValid(TEMPLATE_LITERAL_CHUNK, 'd_end');
  a.ifCmpI('eq', R_TOP, TEMPLATE_DIRECTIVE, 'd_end');
  a.ifNChar(CH('%'), 'd_end');
  a.advance().ifNChar(CH('{'), 'd_percent');
  a.const_(R_T, TEMPLATE_DIRECTIVE).push(S_CTX, R_T);
  a.advance().emit(TEMPLATE_DIRECTIVE_START);
  a.label('d_percent').ifNChar(CH('%'), 'chunk_here');
  a.advance().ifNChar(CH('{'), 'chunk_here');
  a.jmp('chunk_advance');

  a.label('d_end').ifNValid(TEMPLATE_DIRECTIVE_END, 'h_open');
  a.ifCmpI('ne', R_TOP, TEMPLATE_DIRECTIVE, 'h_open');
  a.ifNChar(CH('}'), 'h_open');
  a.call('pop_ctx');
  a.advance().emit(TEMPLATE_DIRECTIVE_END);

  // if (valid_symbols[HEREDOC_IDENTIFIER] && !in_heredoc_context(scanner)) {
  //   String identifier = string_new();
  //   while (iswalnum(lexer->lookahead) || lexer->lookahead == '_' || lexer->lookahead == '-') {
  //     STRING_PUSH(identifier, lexer->lookahead);
  //     advance(lexer);
  //   }
  //   push HEREDOC_TEMPLATE with identifier;
  //   return accept_inplace(lexer, HEREDOC_IDENTIFIER);
  // }
  a.label('h_open').ifNValid(HEREDOC_IDENTIFIER, 'chunk_quoted');
  a.ifCmpI('eq', R_TOP, HEREDOC_TEMPLATE, 'h_close');
  a.const_(R_LEN, 0);
  a.label('h_open_loop').ifNClass(C_IDENT, 'h_open_done');
  a.lookahead(R_C);
  a.alui('and', R_C, 0xff).alui('shl', R_C, 24).alui('sar', R_C, 24);
  a.push(S_CHARS, R_C).alui('add', R_LEN, 1);
  a.advance().jmp('h_open_loop');
  a.label('h_open_done').mov(R_T, R_LEN).alui('shl', R_T, 2).alui('or', R_T, HEREDOC_TEMPLATE);
  a.push(S_CTX, R_T);
  a.emit(HEREDOC_IDENTIFIER);

  // if (valid_symbols[HEREDOC_IDENTIFIER] && in_heredoc_context(scanner) &&
  //     has_leading_whitespace_with_newline) {
  //   String expected_identifier = VEC_BACK(scanner->context_stack).heredoc_identifier;
  //   for (size_t i = 0; i < expected_identifier.len; i++) {
  //     if (lexer->lookahead == expected_identifier.data[i]) advance(lexer);
  //     else return accept_inplace(lexer, TEMPLATE_LITERAL_CHUNK);
  //   }
  //   lexer->mark_end(lexer);
  //   while (iswspace(lexer->lookahead) && lexer->lookahead != '\n') advance(lexer);
  //   if (lexer->lookahead == '\n') {
  //     VEC_POP(scanner->context_stack);
  //     return accept_inplace(lexer, HEREDOC_IDENTIFIER);
  //   }
  //   advance(lexer);
  //   lexer->mark_end(lexer);
  //   return accept_inplace(lexer, TEMPLATE_LITERAL_CHUNK);
  // }
  a.label('h_close').ifCmpI('eq', R_NL, 0, 'chunk_quoted');
  a.peek(S_CTX, R_LEN, 0).alui('sar', R_LEN, 2);
  a.len(S_CHARS, R_I).alu('sub', R_I, R_LEN);   // index of data[0]
  a.len(S_CHARS, R_T);                           // one past data[len - 1]
  a.label('h_close_loop').ifCmp('ge', R_I, R_T, 'h_close_matched');
  a.getidx(S_CHARS, R_C, R_I).lookahead(R_LA);
  a.ifCmp('ne', R_LA, R_C, 'chunk_here');
  a.advance().alui('add', R_I, 1).jmp('h_close_loop');
  a.label('h_close_matched').markEnd();
  a.label('h_close_ws').ifNClass(C_SPACE_NONL, 'h_close_ws_done');
  a.advance().jmp('h_close_ws');
  a.label('h_close_ws_done').ifNChar(CH('\n'), 'h_close_not');
  a.call('pop_ctx');
  a.emit(HEREDOC_IDENTIFIER);
  a.label('h_close_not').advance().markEnd();
  a.emit(TEMPLATE_LITERAL_CHUNK);

  // if (valid_symbols[TEMPLATE_LITERAL_CHUNK] && in_quoted_context(scanner)) {
  //   switch (lexer->lookahead) {
  //     case '\\':
  //       advance(lexer);
  //       switch (lexer->lookahead) {
  //         case '"': case 'n': case 'r': case 't': case '\\':
  //           return accept_and_advance(lexer, TEMPLATE_LITERAL_CHUNK);
  //         case 'u':
  //           for (int i = 0; i < 4; i++) if (!consume_wxdigit(lexer)) return false;
  //           return accept_and_advance(lexer, TEMPLATE_LITERAL_CHUNK);
  //         case 'U':
  //           for (int i = 0; i < 8; i++) if (!consume_wxdigit(lexer)) return false;
  //           return accept_and_advance(lexer, TEMPLATE_LITERAL_CHUNK);
  //         default:
  //           return false;
  //       }
  //   }
  // }
  a.label('chunk_quoted').ifNValid(TEMPLATE_LITERAL_CHUNK, 'fail');
  a.ifCmpI('ne', R_TOP, QUOTED_TEMPLATE, 'chunk_template');
  a.ifNChar(CH('\\'), 'chunk_template');
  a.advance();
  a.ifChar(CH('"'), 'chunk_advance');
  a.ifChar(CH('n'), 'chunk_advance');
  a.ifChar(CH('r'), 'chunk_advance');
  a.ifChar(CH('t'), 'chunk_advance');
  a.ifChar(CH('\\'), 'chunk_advance');
  a.const_(R_I, 4).ifChar(CH('u'), 'hex_loop');
  a.const_(R_I, 8).ifChar(CH('U'), 'hex_loop');
  a.jmp('fail');
  a.label('hex_loop').ifCmpI('eq', R_I, 0, 'chunk_advance');
  a.advance().ifNClass(C_XDIGIT, 'fail');
  a.alui('sub', R_I, 1).jmp('hex_loop');

  // if (valid_symbols[TEMPLATE_LITERAL_CHUNK] && in_template_context(scanner))
  //   return accept_and_advance(lexer, TEMPLATE_LITERAL_CHUNK);
  // return false;
  a.label('chunk_template').ifCmpI('eq', R_TOP, QUOTED_TEMPLATE, 'chunk_advance');
  a.ifCmpI('ne', R_TOP, HEREDOC_TEMPLATE, 'fail');
  a.label('chunk_advance').advance();
  a.label('chunk_here').emit(TEMPLATE_LITERAL_CHUNK);

  a.label('fail').fail();

  // R_TOP = context_stack.len ? VEC_BACK(context_stack).type : -1
  a.label('load_top').const_(R_TOP, -1).len(S_CTX, R_T);
  a.ifCmpI('eq', R_T, 0, 'load_top_done');
  a.peek(S_CTX, R_TOP, 0).alui('and', R_TOP, 3);
  a.label('load_top_done').ret();

  // VEC_POP: drop the header and its identifier's bytes.
  a.label('pop_ctx').pop(S_CTX, R_LEN).alui('sar', R_LEN, 2);
  a.label('pop_ctx_loop').ifCmpI('eq', R_LEN, 0, 'pop_ctx_done');
  a.pop(S_CHARS, R_C).alui('sub', R_LEN, 1).jmp('pop_ctx_loop');
  a.label('pop_ctx_done').ret();

  return {
    entry: 0,
    regPersist: 0,
    stacks: [{ persist: true }, { persist: true }],
    stackInit: [],
    classes: [
      ctype.space,
      punch(ctype.space, [CH('\n')]),
      union(ctype.alnum, one('_'), one('-')),
      ctype.xdigit,
    ],
    maps: [],
    strings: [],
    validSets: [],
    jumpTable: [],
    code: a.build(),
  };
}

module.exports = { build };
