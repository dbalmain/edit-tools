// Pin speculative lookahead through comments and the competing typed-lambda path.
var lambda = (scoped ref /* name */ value, in other) /* arrow */ => value + other;
var read = (ref readonly value) => value;
var typed = (scoped value) => value;
var pair = (false, $"{1}");

// Pin interpolation stack restoration and escapes adjacent to a hole.
var regular = $"{{{pair.Item2}}} {$"nested {1}"}";
var verbatim = $@"a ""{1}""{2}";
var raw = $$"""one {brace}, two {{ $"nested {1}" }}, one "quote"""";
var empty = $"";

// Pin the speculative `#if` token when its first payload is `else`.
if (ALWAYS) { }
#if FEATURE
// Comment before the conditional else arm.
else { }
#endif
