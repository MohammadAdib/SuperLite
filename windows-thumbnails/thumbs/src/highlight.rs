//! Colors text roughly the way the app does. The app parses files properly; this only looks at what's next to what,
//! which is enough for the first few lines at thumbnail size, and never fails or takes long.

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Tok {
    Text, Comment, Meta, Keyword, Str, Escape, Number, Func, Type, Prop, Tag, Attr, Op, Punct, Heading, Link, Quote, Code, Add, Del,
}
use Tok::*;

impl Tok {
    /// Its color in the app's themes (--c-… in style.css).
    pub fn name(self) -> &'static str {
        match self {
            Text => "text", Comment => "c-comment", Meta => "c-meta", Keyword => "c-keyword", Str => "c-string", Escape => "c-escape", Number => "c-number",
            Func => "c-func", Type => "c-type", Prop => "c-prop", Tag => "c-tag", Attr => "c-attr", Op => "c-op", Punct => "c-punct", Heading => "c-heading",
            Link => "c-link", Quote => "c-quote", Code => "c-code", Add => "c-add", Del => "c-del",
        }
    }
}

/// What a language looks like. Words are separated by spaces.
#[derive(Clone, Copy)]
struct Lang {
    keywords: &'static str,
    /// public, static, async…
    modifiers: &'static str,
    /// true, null…
    values: &'static str,
    types: &'static str,
    line: &'static [&'static str],
    block: &'static [(&'static str, &'static str)],
    quotes: &'static str,
    /// Quotes whose strings can go on over several lines.
    long: &'static str,
    /// Color of `name(` and of `.name`; Text if the app doesn't color them.
    call: Tok,
    member: Tok,
    /// Color of Capitalized names.
    caps: Tok,
    /// Color of . and of brackets, commas and semicolons.
    dot: Tok,
    punct: Tok,
    /// Color of @name.
    at: Tok,
    /// `$name`
    dollar: Tok,
    /// `#include` and friends.
    preproc: bool,
    any_case: bool,
    /// JavaScript: regular expressions, `${}`, object keys, types after a colon.
    js: bool,
    jsx: bool,
    /// Other characters that can be part of a name.
    name: &'static str,
}
const BASE: Lang = Lang {
    keywords: "", modifiers: "", values: "", types: "", line: &["//"], block: &[("/*", "*/")], quotes: "\"'", long: "", call: Text, member: Text, caps: Text,
    dot: Text, punct: Text, at: Text, dollar: Text, preproc: false, any_case: false, js: false, jsx: false, name: "",
};
/// Languages the app has a full parser for tell calls, members and types apart.
const FULL: Lang = Lang { call: Func, member: Prop, dot: Op, punct: Punct, at: Meta, ..BASE };

const JS: Lang = Lang {
    keywords: "for while do if else switch try catch finally return throw break continue default case in of await yield void typeof delete instanceof let var const using function class extends import export from as with debugger new this type enum interface implements namespace module declare is keyof unique infer asserts satisfies",
    modifiers: "get set async static abstract global public private protected readonly override",
    values: "true false null undefined NaN Infinity super",
    long: "`", js: true, name: "$", ..FULL
};
const TS: Lang = Lang { types: "string number boolean any unknown never object symbol bigint", ..JS };
const PY: Lang = Lang {
    keywords: "for while if elif else try except finally return raise break continue with pass assert await yield match case in not and or is del from def class global nonlocal lambda import as",
    modifiers: "async", values: "True False None", line: &["#"], block: &[], ..FULL
};
const CPP: Lang = Lang {
    keywords: "typedef struct union enum class typename decltype auto template operator friend noexcept namespace using requires concept import export module if else switch for while do case default return break continue goto throw try catch co_return co_yield co_await new sizeof delete static_assert this",
    modifiers: "extern static register thread_local inline const volatile restrict _Atomic mutable constexpr constinit consteval virtual explicit public private protected final override",
    values: "NULL nullptr true false", types: "int char float double void bool unsigned signed long short size_t ssize_t wchar_t int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t string vector map vec2 vec3 vec4 mat3 mat4 sampler2D String byte",
    caps: Type, preproc: true, ..FULL
};
const RUST: Lang = Lang {
    keywords: "const macro_rules struct union enum type fn impl trait let static mod use crate for if else loop while match continue break return await as in ref where _ super dyn self",
    modifiers: "pub unsafe async mut extern default move", values: "true false",
    types: "u8 u16 u32 u64 u128 usize i8 i16 i32 i64 i128 isize f32 f64 bool char str Self", quotes: "\"", long: "\"", caps: Type, ..FULL
};
const GO: Lang = Lang {
    keywords: "package import type var const func struct interface map chan for range if else switch case default select return break continue goto fallthrough go defer",
    values: "true false nil iota", types: "string int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 uintptr byte rune float32 float64 complex64 complex128 bool error any",
    long: "`", ..FULL
};
const JAVA: Lang = Lang {
    keywords: "class interface extends implements enum var module package import new super assert open to with void switch case default while for if else do try catch finally return throw throws break continue this instanceof record yield",
    modifiers: "public protected private abstract static final synchronized native transient volatile strictfp sealed permits",
    values: "true false null", types: "int long short byte char float double boolean", caps: Type, member: Text, ..FULL
};
const PHP: Lang = Lang {
    keywords: "namespace use class extends implements interface trait enum function fn if else elseif foreach for while do switch case default match throw try catch finally new return echo print as break continue instanceof global isset unset empty require require_once include include_once and or xor clone yield const",
    modifiers: "public private protected static abstract final readonly", values: "true false null TRUE FALSE NULL", types: "int string bool float array void mixed self callable iterable object never",
    line: &["//", "#"], long: "\"'", dot: Op, name: "$", ..FULL
};
const CS: Lang = Lang {
    keywords: "abstract as async await base break case catch checked class const continue default delegate do else enum event explicit extern finally fixed for foreach goto if implicit in init interface internal is lock namespace new operator out override params private protected public readonly record ref required return sealed sizeof stackalloc static struct switch this throw try typeof unchecked unsafe using virtual void volatile while add alias ascending descending dynamic from get global group into join let orderby partial remove select set value var yield",
    values: "true false null", types: "Action Boolean Byte Char DateTime DateTimeOffset Decimal Double Func Guid Int16 Int32 Int64 Object SByte Single String Task TimeSpan UInt16 UInt32 UInt64 bool byte char decimal double short int long object sbyte float string ushort uint ulong",
    at: Meta, preproc: true, ..BASE
};
const KOTLIN: Lang = Lang {
    keywords: "package as typealias class interface this super val operator var fun for is in This throw return annotation break continue object if else while do try when !in !is as? file import where by get set abstract enum open inner override private public internal protected catch finally out final vararg reified dynamic companion constructor init sealed field property receiver param sparam lateinit data inline noinline tailrec external crossinline const operator infix suspend actual expect setparam",
    values: "true false null", types: "Boolean Byte Character CharSequence Class ClassLoader Cloneable Comparable Compiler Double Exception Float Integer Long Math Number Object Package Pair Process Runtime Runnable SecurityManager Short StackTraceElement StrictMath String StringBuffer System Thread ThreadGroup ThreadLocal Throwable Triple Void Annotation Any BooleanArray ByteArray Char CharArray DeprecationLevel DoubleArray Enum FloatArray Function Int IntArray Lazy LazyThreadSafetyMode LongArray Nothing ShortArray Unit",
    at: Meta, long: "", ..BASE
};
const SWIFT: Lang = Lang {
    keywords: "_ var let class enum extension import protocol struct func typealias associatedtype open public internal fileprivate private deinit init new override self subscript super convenience dynamic final indirect lazy required static unowned weak willSet didSet get set break case continue default defer do else fallthrough for guard if in repeat return switch throw try where while catch throws rethrows async await is as",
    values: "true false nil", types: "Array Bool Character Dictionary Double Float Int Int8 Int16 Int32 Int64 Never Optional Set String UInt8 UInt16 UInt32 UInt64 Void Any AnyObject", member: Prop, punct: Punct, at: Attr, ..BASE
};
const SH: Lang = Lang {
    keywords: "if then do else elif while until for in esac fi fin fil done exit set unset export function case local return declare readonly", values: "true false",
    line: &["#"], block: &[], long: "\"'", name: "-", ..BASE
};
const PS: Lang = Lang {
    keywords: "begin break catch class continue data default do dynamicparam else elseif end exit filter finally for foreach from function if in param process return switch throw trap try until using where while",
    values: "", line: &["#"], block: &[("<#", "#>")], long: "\"'", punct: Punct, dot: Punct, any_case: true, name: "$-", ..BASE
};
const SQL: Lang = Lang {
    keywords: "select as from left right inner outer full cross join on and or where group by having order desc asc limit offset insert into values update set delete create table index view unique primary key foreign references not default drop alter add column distinct union all exists in is like between case when then else end with returning if replace begin commit rollback transaction constraint check cascade count trigger function procedure declare return language using grant to",
    values: "true false null", types: "integer int bigint smallint varchar char text timestamp date time boolean bool numeric decimal real float double precision serial bigserial uuid json jsonb blob bytea",
    line: &["--"], punct: Punct, any_case: true, ..BASE
};
const RUBY: Lang = Lang {
    keywords: "alias and BEGIN begin break case class def defined? do else elsif END end ensure false for if in module next not or redo rescue retry return self super then true undef unless until when while yield nil raise throw catch fail loop callcc caller lambda proc public protected private require load require_relative extend autoload __END__ __FILE__ __LINE__ __dir__",
    line: &["#"], block: &[("\n=begin", "\n=end")], long: "\"'", caps: Tag, member: Prop, dot: Op, name: "?", ..BASE
};
const LUA: Lang = Lang {
    keywords: "and break elseif false nil not or return true function end if then else do while repeat until for in local goto", line: &["--"], block: &[("--[[", "]]"), ("[[", "]]")], ..BASE
};

fn lang(id: &str) -> Lang {
    match id {
        "js" | "json5" => JS,
        "jsx" => Lang { jsx: true, ..JS },
        "ts" => TS,
        "tsx" => Lang { jsx: true, ..TS },
        "py" => PY,
        "cpp" | "c" => CPP,
        "objc" => Lang { at: Keyword, call: Text, member: Text, punct: Text, dot: Text, ..CPP },
        "rust" => RUST,
        "go" => GO,
        "java" => JAVA,
        "php" => PHP,
        "csharp" => CS,
        "kotlin" => KOTLIN,
        "swift" => SWIFT,
        "sh" => SH,
        "powershell" => PS,
        "sql" => SQL,
        "ruby" => RUBY,
        "lua" => LUA,
        "scala" => Lang { keywords: "abstract case catch class def do else extends final finally for forSome if implicit import lazy match new null object override package private protected return sealed super this throw trait try type val var while with yield using given enum then export", types: KOTLIN.types, ..KOTLIN },
        "dart" => Lang { keywords: "this super static final const abstract class extends external factory implements mixin get native set typedef with enum throw rethrow assert break case continue default in return new deferred async await covariant try catch finally do else for if switch while import library export part of show hide is as extension on yield late required sealed base interface when inline", types: "", values: "true false null", ..KOTLIN },
        "groovy" => Lang { keywords: "abstract as assert boolean break byte case catch char class const continue def default do double else enum extends final finally float for goto if implements import in instanceof int interface long native new package private protected public return short static strictfp super switch synchronized threadsafe throw throws trait transient try void volatile while", values: "true false null this", ..KOTLIN },
        "proto" => Lang { keywords: "package message import syntax required optional repeated reserved default extensions packed bool bytes double enum float string int32 int64 uint32 uint64 sint32 sint64 fixed32 fixed64 sfixed32 sfixed64 option service rpc returns oneof map stream", values: "true false", ..BASE },
        "r" => Lang { keywords: "if else repeat while function for in next break return library require", values: "TRUE FALSE NULL NA NaN Inf T F", line: &["#"], block: &[], name: ".", ..BASE },
        "julia" => Lang { keywords: "abstract baremodule begin break catch const continue do else elseif end export finally for function global if import in isa let local macro module mutable primitive quote return struct try type using where while", values: "true false nothing missing", line: &["#"], block: &[("#=", "=#"), ("\"\"\"", "\"\"\"")], at: Meta, name: "!", ..BASE },
        "perl" => Lang { keywords: "my our local use no package sub if elsif else unless while until for foreach return last next redo die warn print printf say push pop shift unshift join split keys values each defined ref bless qw eq ne lt gt le ge and or not", line: &["#"], block: &[("\n=pod", "\n=cut"), ("\n=head", "\n=cut")], dollar: Prop, name: "$@%", ..BASE },
        "haskell" => Lang { keywords: "case class data default deriving do else foreign if import in infix infixl infixr instance let module newtype of then type where qualified as hiding", line: &["--"], block: &[("{-", "-}")], caps: Type, quotes: "\"", name: "'", ..BASE },
        "elm" => Lang { keywords: "case of as if then else let in type alias module where import exposing port", line: &["--"], block: &[("{-", "-}")], caps: Type, quotes: "\"", ..BASE },
        "erlang" => Lang { keywords: "after begin catch case cond end fun if let of query receive try when", line: &["%"], block: &[], ..BASE },
        "clojure" => Lang { keywords: "def defn defn- defmacro defmulti defmethod defprotocol defrecord let fn if if-let when when-let cond case do loop recur ns require use import for doseq -> ->> and or not", values: "true false nil", line: &[";"], block: &[], quotes: "\"", long: "\"", name: "-:!?*><", ..BASE },
        "pascal" => Lang { keywords: "absolute and array as begin case class const constructor destructor div do downto else end except finally for function goto if implementation in inherited interface is label mod nil not object of on operator or packed private procedure program property protected public published raise record repeat set shl shr string then to try type unit until uses var while with xor", line: &["//"], block: &[("{", "}"), ("(*", "*)")], quotes: "'", any_case: true, ..BASE },
        "vb" => Lang { keywords: "addhandler addressof and andalso as byref byval call case catch class const continue declare default delegate dim do each else elseif end enum erase error event exit explicit finally for friend function get goto handles if implements imports in inherits interface is isnot let lib like loop me mod module mustinherit mustoverride mybase namespace new next not nothing notinheritable of on option optional or orelse overloads overridable overrides paramarray partial preserve private property protected public raiseevent readonly redim resume return select set shadows shared static step stop structure sub then throw to try until using wend when while with withevents writeonly xor", values: "true false", types: "boolean byte char date decimal double integer long object short single string variant", line: &["'"], block: &[], quotes: "\"", any_case: true, ..BASE },
        "verilog" => Lang { keywords: "always always_comb always_ff always_latch and assign automatic begin bit case casex casez class const default define disable do else end endcase endclass endfunction endgenerate endinterface endmodule endpackage endtask enum event for forever fork function generate genvar if import initial inout input int integer interface join localparam logic modport module negedge not or output package packed parameter posedge real reg repeat return signed string struct supply0 supply1 task time tri typedef union unsigned var virtual void wait while wire", name: "$`", ..BASE },
        "vhdl" => Lang { keywords: "abs access after alias all and architecture array assert attribute begin block body buffer bus case component configuration constant disconnect downto else elsif end entity exit file for function generate generic group guarded if impure in inertial inout is label library linkage literal loop map mod nand new next nor not null of on open or others out package port process pure range record register reject rem report return rol ror select severity signal sla sll sra srl subtype then to transport type unaffected units until use variable wait when while with xnor xor", line: &["--"], block: &[], quotes: "\"", any_case: true, ..BASE },
        "cmake" => Lang { line: &["#"], block: &[], quotes: "\"", long: "\"", punct: Punct, dollar: Prop, ..BASE },
        "nginx" => Lang { keywords: "server location listen server_name root index proxy_pass proxy_set_header return rewrite if set include upstream http events worker_processes worker_connections error_page access_log error_log gzip gzip_types ssl_certificate ssl_certificate_key try_files add_header expires allow deny fastcgi_pass fastcgi_param user pid default_type sendfile keepalive_timeout", line: &["#"], block: &[], dollar: Prop, ..BASE },
        "docker" => Lang { keywords: "from run cmd label maintainer expose env add copy entrypoint volume user workdir arg onbuild stopsignal healthcheck shell as", line: &["#"], block: &[], any_case: true, dollar: Prop, ..BASE },
        "latex" => Lang { line: &["%"], block: &[], quotes: "", ..BASE },
        "make" | "batch" | "text" => Lang { line: &[], block: &[], quotes: "", ..BASE },
        _ => BASE,
    }
}

fn is_name(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

struct Lexer<'a> {
    t: &'a [char],
    out: Vec<Tok>,
    i: usize,
}

/// The color of every character.
pub fn highlight(id: &str, text: &[char]) -> Vec<Tok> {
    let mut x = Lexer { t: text, out: vec![Text; text.len()], i: 0 };
    let end = text.len();
    match id {
        "json" => x.json(),
        "xml" | "html" | "vue" => x.markup(end, id != "xml", 0),
        "css" | "scss" | "less" | "sass" => x.css(end, id != "css"),
        "md" => x.markdown(),
        "yaml" => x.yaml(),
        "toml" => x.toml(),
        "ini" => x.ini(),
        "csv" => x.csv(),
        "log" => x.log(),
        "diff" => x.diff(),
        "ignore" => x.ignore(),
        "make" => x.make(),
        "batch" => x.batch(),
        "latex" => x.latex(),
        "text" => {}
        "php" => {
            // Markup up to the first <?php
            let at = x.find("<?", 0).unwrap_or(end);
            x.markup(at, true, 0);
            x.i = at;
            if at < end {
                let n = if x.at("<?php") { 5 } else { 2 };
                x.eat(n, Meta);
                x.code(end, &PHP);
            }
        }
        _ => x.code(end, &lang(id)),
    }
    x.out
}

impl Lexer<'_> {
    fn c(&self, at: usize) -> char {
        self.t.get(at).copied().unwrap_or('\0')
    }
    fn at(&self, s: &str) -> bool {
        s.chars().enumerate().all(|(n, c)| self.c(self.i + n) == c)
    }
    fn find(&self, s: &str, from: usize) -> Option<usize> {
        let s: Vec<char> = s.chars().collect();
        (from..self.t.len().saturating_sub(s.len() - 1)).find(|&i| self.t[i..].starts_with(&s))
    }
    fn eat(&mut self, n: usize, tok: Tok) {
        self.to(self.i + n, tok);
    }
    /// Colors everything up to `end`.
    fn to(&mut self, end: usize, tok: Tok) {
        let end = end.min(self.t.len());
        if end > self.i {
            self.out[self.i..end].fill(tok);
            self.i = end;
        }
    }
    fn eol(&self) -> usize {
        (self.i..self.t.len()).find(|&i| self.t[i] == '\n').unwrap_or(self.t.len())
    }
    /// Is this the first thing on its line?
    fn first(&self) -> bool {
        self.t[..self.i].iter().rev().take_while(|&&c| c != '\n').all(|c| c.is_whitespace())
    }
    fn sol(&self) -> bool {
        self.i == 0 || self.t[self.i - 1] == '\n'
    }
    fn while_(&self, from: usize, f: impl Fn(char) -> bool) -> usize {
        (from..self.t.len()).find(|&i| !f(self.t[i])).unwrap_or(self.t.len())
    }
    fn after_space(&self, from: usize) -> char {
        self.c(self.while_(from, |c| c == ' ' || c == '\t'))
    }
    fn word(&self, from: usize, to: usize) -> String {
        self.t[from..to].iter().collect()
    }
    /// The end of a string that starts here.
    fn string_end(&self, long: bool, end: usize) -> usize {
        let q = self.c(self.i);
        let mut j = self.i + 1;
        while j < end {
            match self.t[j] {
                '\\' => j += 1,
                '\n' if !long => return j,
                c if c == q => return j + 1,
                _ => {}
            }
            j += 1;
        }
        end
    }
    fn escapes(&mut self, from: usize) {
        let mut j = from;
        while j + 1 < self.i {
            if self.t[j] == '\\' {
                self.out[j] = Escape;
                self.out[j + 1] = Escape;
                j += 1;
            }
            j += 1;
        }
    }
    fn number(&mut self) -> bool {
        let c = self.c(self.i);
        let digit = c.is_ascii_digit() || (c == '.' && self.c(self.i + 1).is_ascii_digit());
        if digit {
            let mut j = self.i + 1;
            while is_name(self.c(j)) || (self.c(j) == '.' && self.c(j + 1).is_ascii_digit()) || (matches!(self.c(j), '+' | '-') && matches!(self.c(j - 1), 'e' | 'E') && !self.at("0x")) {
                j += 1;
            }
            self.to(j, Number);
        }
        digit
    }

    /// Anything with keywords, comments and strings.
    fn code(&mut self, end: usize, l: &Lang) {
        #[derive(PartialEq, Clone, Copy)]
        enum In { Block, Object, Class, Other }
        let set = |s: &'static str| s.split(' ').collect::<std::collections::HashSet<_>>();
        let (keywords, modifiers, values, types) = (set(l.keywords), set(l.modifiers), set(l.values), set(l.types));
        let has_types = !l.types.is_empty();
        // What came before: the last character that isn't a space, and the last word if nothing followed it
        let (mut last, mut word) = ('\0', String::new());
        let mut nest: Vec<In> = vec![];
        let (mut class_next, mut use_line) = (false, false);
        while self.i < end {
            let (i, c) = (self.i, self.t[self.i]);
            if c.is_whitespace() {
                if c == '\n' && l.preproc {
                    word.clear();
                }
                self.i += 1;
                continue;
            }
            if i == 0 && self.at("#!") {
                let e = self.eol();
                self.to(e, if l.js { Comment } else { Meta });
                continue;
            }
            if let Some((_, close)) = l.block.iter().find(|(open, _)| match open.strip_prefix('\n') {
                Some(o) => self.sol() && self.at(o),
                None => self.at(open),
            }) {
                let e = self.find(close, i + 2).map_or(end, |e| e + close.len());
                self.to(e.min(end), Comment);
                continue;
            }
            if l.line.iter().any(|s| self.at(s)) && !(l.line == ["#"] && i > 0 && !self.t[i - 1].is_whitespace() && !matches!(self.t[i - 1], ';' | '(' | ')' | ',')) {
                let e = self.eol();
                self.to(e.min(end), Comment);
                continue;
            }
            if l.preproc && c == '#' && self.first() {
                let e = self.while_(self.while_(i + 1, |c| c == ' '), is_name);
                let directive = self.word(i, e).replace(' ', "");
                self.to(e, Meta);
                let eol = self.eol();
                if directive == "#include" || directive == "#import" {
                    self.i = self.while_(self.i, |c| c == ' ');
                    self.to(eol, Str);
                } else if directive == "#define" {
                    self.i = self.while_(self.while_(self.i, |c| c == ' '), is_name);
                    if self.c(self.i) == '(' {
                        self.i = self.while_(self.i, |c| c != ')' && c != '\n') + 1;
                    }
                    self.to(eol, Meta);
                }
                continue;
            }
            // Rust's #[attributes]
            if self.at("#[") || self.at("#![") {
                let e = self.while_(i, |c| c != ']' && c != '\n') + 1;
                self.to(e.min(end), Meta);
                continue;
            }
            if l.quotes.contains(c) || l.long.contains(c) {
                let triple = [c; 3].iter().collect::<String>();
                if self.at(&triple) && c != '`' {
                    let e = self.find(&triple, i + 3).map_or(end, |e| e + 3);
                    self.to(e.min(end), Str);
                } else {
                    let e = self.string_end(l.long.contains(c), end);
                    self.to(e, Str);
                    if l.js && c == '`' {
                        self.template(i, e, l);
                    }
                    if l.call == Func {
                        self.escapes(i);
                    }
                }
                (last, word) = ('"', String::new());
                continue;
            }
            // 'a' in Rust, and not 'a
            if l.quotes == "\"" && c == '\'' && l.call == Func {
                let n = if self.c(i + 1) == '\\' { 4 } else { 3 };
                if self.c(i + n - 1) == '\'' {
                    self.eat(n, Str);
                } else {
                    let e = self.while_(i + 1, is_name);
                    self.to(e, Prop);
                }
                last = '"';
                continue;
            }
            if self.number() {
                (last, word) = ('0', String::new());
                continue;
            }
            if l.js && c == '/' && (matches!(last, '\0' | '(' | ',' | '=' | ':' | '[' | '!' | '&' | '|' | '?' | '{' | '}' | ';' | '>') || word == "return") {
                let (mut j, mut class) = (i + 1, false);
                while j < end && self.t[j] != '\n' && (self.t[j] != '/' || class) {
                    match self.t[j] {
                        '\\' => j += 1,
                        '[' => class = true,
                        ']' => class = false,
                        _ => {}
                    }
                    j += 1;
                }
                let e = self.while_(j + 1, |c| c.is_ascii_lowercase());
                self.to(e.min(end), Escape);
                last = '"';
                continue;
            }
            if l.jsx && c == '<' && (matches!(last, '\0' | '(' | ',' | '=' | ':' | '&' | '?' | '{' | '}' | ';' | '>') || word == "return") && (self.c(i + 1).is_alphabetic() || self.c(i + 1) == '>') {
                self.jsx(end, l);
                last = ')';
                continue;
            }
            if c == '@' && l.at != Text && is_name(self.c(i + 1)) {
                if l.at == Meta && l.js || l.keywords == PY.keywords {
                    self.eat(1, Meta);
                } else {
                    let e = self.while_(i + 1, is_name);
                    self.to(e, l.at);
                }
                last = '@';
                continue;
            }
            // ${NAME}, $(command) and $name
            if c == '$' && !l.js {
                let shell = l.keywords == SH.keywords;
                if shell && self.c(i + 1) == '(' {
                    let e = self.while_(i, |c| c != ')' && c != '\n') + 1;
                    self.to(e.min(end), Quote);
                    continue;
                }
                if self.c(i + 1) == '{' {
                    let e = self.while_(i, |c| c != '}' && c != '\n') + 1;
                    self.to(e.min(end), l.dollar);
                    continue;
                }
            }
            if self.t[i] == ':' && l.caps == Tag && self.c(i + 1).is_alphabetic() && last != ':' {
                let e = self.while_(i + 1, |c| is_name(c) || c == '?' || c == '!');
                self.to(e, Number); // :symbol
                last = '0';
                continue;
            }
            if c == '@' && l.caps == Tag {
                let e = self.while_(self.while_(i, |c| c == '@'), is_name);
                self.to(e, Prop);
                last = 'a';
                continue;
            }
            // A shell's -option and PowerShell's -Operator
            if c == '-' && l.name.contains('-') && i > 0 && self.t[i - 1].is_whitespace() && (self.c(i + 1).is_alphabetic() || self.c(i + 1) == '-') {
                let e = self.while_(i, |c| is_name(c) || c == '-');
                let dashes = self.while_(i, |c| c == '-');
                if l.punct == Punct {
                    self.to(dashes, Op);
                    self.to(e, Text);
                } else {
                    self.to(e, Attr);
                }
                last = 'a';
                continue;
            }
            if is_name(c) || (l.name.contains(c) && c != '-') {
                let mut e = self.while_(i + 1, |c| is_name(c) || l.name.contains(c));
                while e > i + 1 && self.t[e - 1] == '-' {
                    e -= 1;
                }
                let w = self.word(i, e.min(end));
                let key = if l.any_case { w.to_lowercase() } else { w.clone() };
                let next = self.after_space(e);
                let member = last == '.' || (last == '>' && i > 1 && self.t[i - 1] == '>' && self.t[i - 2] == '-');
                let called = next == '(' && (l.call == Func);
                let here = nest.last().copied().unwrap_or(In::Block);
                // `name:` in an object, or a class's fields and methods
                let is_key = l.js && !member && match here {
                    In::Object => matches!(last, '{' | ',') && (next == ':' || next == '?'),
                    In::Class => (matches!(last, '{' | ';' | '}' | '"' | '0' | ')') || modifiers.contains(word.as_str()) || self.first()) && matches!(next, ':' | '=' | '?' | ';' | '!' | '\n'),
                    _ => false,
                };
                let capital = w.starts_with(char::is_uppercase) && (w.len() == 1 || w.contains(char::is_lowercase));
                let tok = if member && l.keywords == JAVA.keywords {
                    if called { Func } else { Text }
                } else if member && l.member != Text {
                    if called && l.keywords != GO.keywords && l.caps != Tag { Func } else { l.member }
                } else if is_key {
                    Prop
                } else if keywords.contains(key.as_str()) && !(l.js && matches!(w.as_str(), "type" | "from" | "of" | "as" | "is" | "module" | "namespace" | "declare" | "unique") && matches!(next, ',' | ')' | '=' | '.' | ':' | ';' | '(' | '}' | '?')) {
                    Keyword
                } else if values.contains(key.as_str()) {
                    Number
                } else if modifiers.contains(w.as_str()) && !(l.js && !next.is_alphanumeric() && !matches!(next, '_' | '*' | '{' | '(' | '[')) {
                    Meta
                } else if has_types && types.contains(key.as_str()) && !(l.js && last != ':' && last != '<' && last != '|' && last != '&' && last != '>' && word.is_empty()) {
                    Type
                } else if l.call == Func && matches!(word.as_str(), "class" | "interface" | "type" | "enum" | "struct" | "trait" | "impl" | "extends" | "implements" | "new" | "namespace") {
                    Type
                } else if l.call == Func && self.c(e) == ':' && self.c(e + 1) == ':' && l.keywords != PHP.keywords {
                    Type
                } else if called && !(l.caps == Type && capital && l.keywords == RUST.keywords && last == ':' && use_line) {
                    if l.js && here == In::Class && !matches!(last, '=' | '(' | ',') && word != "return" { Func } else { l.call }
                } else if l.js && (matches!(last, ':' | '<' | '|' | '&') || matches!(word.as_str(), "as" | "keyof" | "satisfies" | "is")) && capital && here != In::Object && next != '.' {
                    Type
                } else if l.caps == Tag && w.starts_with(char::is_uppercase) {
                    Tag
                } else if l.caps == Type && capital && !use_line && next != '.' {
                    Type
                } else if w.starts_with('$') {
                    if w == "$this" { Prop } else { l.dollar }
                } else {
                    Text
                };
                self.to(e.min(end), tok);
                if matches!(w.as_str(), "class" | "interface") {
                    class_next = true;
                }
                if tok == Keyword && matches!(w.as_str(), "use" | "import") {
                    use_line = true;
                }
                (last, word) = ('a', w);
                continue;
            }
            // Brackets, separators and operators
            match c {
                '{' => {
                    nest.push(if class_next { In::Class } else if matches!(last, '=' | '(' | ',' | ':' | '[' | '?' | '|' | '&' | '>') && !(last == '>' && i > 0 && self.t[..i].iter().rev().find(|c| !c.is_whitespace()) == Some(&'>') && self.arrow_before(i)) || matches!(word.as_str(), "return" | "const" | "let" | "import" | "export" | "default") && last == 'a' { In::Object } else { In::Block });
                    class_next = false;
                }
                '(' | '[' => nest.push(In::Other),
                '}' | ')' | ']' => {
                    nest.pop();
                }
                ';' => use_line = false,
                _ => {}
            }
            let tok = match c {
                '.' if self.at("...") => {
                    self.eat(2, l.punct);
                    l.punct
                }
                '.' => l.dot,
                '=' if self.at("=>") && l.punct == Punct => {
                    self.eat(1, Punct);
                    Punct
                }
                '(' | ')' | '[' | ']' | '{' | '}' | ',' | ';' => l.punct,
                ':' if l.punct == Punct => if l.js && last == '?' { Op } else { Punct },
                '<' | '>' if l.punct == Punct && l.caps == Type && self.c(i + 1) != ' ' && (last == 'a' || last == '>') => Punct,
                '<' | '>' | '=' | '+' | '-' | '*' | '/' | '%' | '&' | '|' | '!' | '?' | '^' | '~' | ':' if l.keywords != SH.keywords || c == '=' => Op,
                '\\' if l.punct == Punct => Punct,
                _ => Text,
            };
            self.eat(1, tok);
            last = c;
            word.clear();
        }
        self.i = end;
    }
    /// Does `=>` come before the brace at `i`?
    fn arrow_before(&self, i: usize) -> bool {
        let mut back = self.t[..i].iter().rev().skip_while(|c| c.is_whitespace());
        back.next() == Some(&'>') && back.next() == Some(&'=')
    }
    /// The code inside `${}`.
    fn template(&mut self, from: usize, end: usize, l: &Lang) {
        let mut j = from;
        while j + 1 < end {
            if self.t[j] == '$' && self.t[j + 1] == '{' {
                let (mut e, mut depth) = (j + 2, 1);
                while e < end {
                    match self.t[e] {
                        '{' => depth += 1,
                        '}' => depth -= 1,
                        _ => {}
                    }
                    if depth == 0 {
                        break;
                    }
                    e += 1;
                }
                self.i = j;
                self.eat(2, Escape);
                self.out[j + 2..e].fill(Text);
                self.code(e, l);
                self.eat(1, Escape);
                j = e;
            }
            j += 1;
        }
        self.i = end;
    }
    /// An element with everything in it.
    fn jsx(&mut self, end: usize, l: &Lang) {
        let mut depth = 0;
        while self.i < end {
            match self.t[self.i] {
                '<' => {
                    let closing = self.c(self.i + 1) == '/';
                    self.eat(if closing { 2 } else { 1 }, Punct);
                    let e = self.while_(self.i, |c| is_name(c) || matches!(c, '.' | '-' | ':'));
                    let component = self.c(self.i).is_uppercase();
                    self.to(e, if component { Type } else { Tag });
                    // Attributes
                    let mut own = false;
                    while self.i < end && self.t[self.i] != '>' {
                        match self.t[self.i] {
                            '"' | '\'' => {
                                let e = self.string_end(true, end);
                                self.to(e, Str)
                            }
                            '{' => self.braces(end, l),
                            '=' => self.eat(1, Op),
                            '/' => {
                                own = true;
                                self.eat(1, Punct)
                            }
                            c if is_name(c) => {
                                let e = self.while_(self.i, |c| is_name(c) || c == '-');
                                self.to(e, Attr)
                            }
                            _ => self.i += 1,
                        }
                    }
                    self.eat(1, Punct);
                    if closing {
                        depth -= 1;
                    } else if !own {
                        depth += 1;
                    }
                    if depth <= 0 {
                        return;
                    }
                }
                '{' => self.braces(end, l),
                _ => self.i += 1,
            }
        }
    }
    fn braces(&mut self, end: usize, l: &Lang) {
        let (mut e, mut depth) = (self.i, 0);
        while e < end {
            match self.t[e] {
                '{' => depth += 1,
                '}' => depth -= 1,
                _ => {}
            }
            if depth == 0 {
                break;
            }
            e += 1;
        }
        self.eat(1, Punct);
        self.code(e, l);
        self.eat(1, Punct);
    }

    fn json(&mut self) {
        while self.i < self.t.len() {
            match self.t[self.i] {
                '"' | '\'' => {
                    let e = self.string_end(false, self.t.len());
                    let key = self.c(self.while_(e, |c| c.is_whitespace())) == ':';
                    self.to(e, if key { Prop } else { Str });
                }
                '{' | '}' | '[' | ']' | ':' | ',' => self.eat(1, Punct),
                '/' if self.at("//") => self.to(self.eol(), Comment),
                '/' if self.at("/*") => {
                    let e = self.find("*/", self.i).map_or(self.t.len(), |e| e + 2);
                    self.to(e, Comment)
                }
                c if is_name(c) || c == '-' => {
                    let e = self.while_(self.i + 1, |c| is_name(c) || matches!(c, '.' | '-' | '+'));
                    self.to(e, Number);
                }
                _ => self.i += 1,
            }
        }
    }

    /// XML and HTML, up to `end`. `html` has scripts and styles in it.
    fn markup(&mut self, end: usize, html: bool, from: usize) {
        self.i = self.i.max(from);
        while self.i < end {
            if self.at("<!--") {
                let e = self.find("-->", self.i).map_or(end, |e| e + 3);
                self.to(e.min(end), Comment);
            } else if self.at("<!") || self.at("<?") {
                let e = self.while_(self.i, |c| c != '>') + 1;
                self.to(e.min(end), Meta);
            } else if self.t[self.i] == '<' && (self.c(self.i + 1).is_alphabetic() || self.c(self.i + 1) == '/') {
                self.eat(if self.c(self.i + 1) == '/' { 2 } else { 1 }, Punct);
                let closing = self.t[self.i - 1] == '/';
                let e = self.while_(self.i, |c| !c.is_whitespace() && c != '>' && c != '/');
                let name = self.word(self.i, e).to_lowercase();
                self.to(e, Tag);
                let mut lang_ts = false;
                while self.i < end && self.t[self.i] != '>' {
                    match self.t[self.i] {
                        '"' | '\'' => {
                            let e = self.string_end(true, end);
                            lang_ts |= self.word(self.i, e).contains("ts");
                            self.to(e, Str)
                        }
                        '=' => self.eat(1, Op),
                        '/' => self.eat(1, Punct),
                        c if c.is_whitespace() => self.i += 1,
                        _ => {
                            let value = self.t[self.i - 1] == '=';
                            let e = self.while_(self.i, |c| !c.is_whitespace() && !matches!(c, '>' | '=' | '/' | '"')).max(self.i + 1);
                            self.to(e.min(end), if value { Str } else { Attr })
                        }
                    }
                }
                self.eat(1, Punct);
                if html && !closing && (name == "script" || name == "style") {
                    let e = self.find(&format!("</{name}"), self.i).unwrap_or(end).min(end);
                    if name == "style" { self.css(e, true) } else { self.code(e, if lang_ts { &TS } else { &JS }) }
                }
            } else if self.t[self.i] == '&' {
                let e = self.while_(self.i + 1, |c| c.is_alphanumeric() || c == '#');
                if self.c(e) == ';' { self.to(e + 1, Str) } else { self.i += 1 }
            } else {
                self.i += 1;
            }
        }
        self.i = end;
    }

    fn css(&mut self, end: usize, nested: bool) {
        let name = |c: char| is_name(c) || c == '-';
        let mut depth = 0;
        // Past the colon of `property: value`
        let mut value = false;
        while self.i < end {
            let (i, c) = (self.i, self.t[self.i]);
            match c {
                '/' if self.at("/*") => {
                    let e = self.find("*/", i).map_or(end, |e| e + 2);
                    self.to(e.min(end), Comment)
                }
                '/' if nested && self.at("//") => {
                    let e = self.eol();
                    self.to(e.min(end), Comment)
                }
                '"' | '\'' => {
                    let e = self.string_end(false, end);
                    self.to(e, Str)
                }
                '{' | '}' | ';' => {
                    if c == '{' { depth += 1 } else if c == '}' { depth -= 1 }
                    value = false;
                    self.eat(1, Punct)
                }
                '!' => {
                    let e = self.while_(i + 1, name);
                    self.to(e, Meta)
                }
                '@' => {
                    let e = self.while_(i + 1, name);
                    self.to(e, Keyword);
                    value = true;
                }
                '$' => {
                    let e = self.while_(i + 1, name);
                    self.to(e, Prop)
                }
                '#' if value => {
                    let e = self.while_(i + 1, name);
                    self.to(e, Number)
                }
                '#' | '.' if !value => {
                    self.eat(1, Op);
                    let e = self.while_(self.i, name);
                    self.to(e, if c == '#' { Prop } else { Type })
                }
                ':' => {
                    // A value, or a selector's :hover
                    let stop = self.while_(i, |c| !matches!(c, ';' | '{' | '}'));
                    let selector = self.c(stop) == '{' && self.c(i + 1) != ' ' && !value;
                    let n = if self.at("::") { 2 } else { 1 };
                    self.eat(n, Punct);
                    if selector {
                        let e = self.while_(self.i, name);
                        self.to(e, Type)
                    } else if depth > 0 || nested {
                        value = true
                    }
                }
                '(' if self.word(i.saturating_sub(3), i) == "url" => {
                    self.eat(1, Punct);
                    let e = self.while_(self.i, |c| c != ')');
                    self.to(e.min(end), Str)
                }
                '(' | ')' | ',' | '[' | ']' => self.eat(1, Punct),
                c if c.is_ascii_digit() || (matches!(c, '.' | '-' | '+') && (self.c(i + 1).is_ascii_digit() || self.c(i + 1) == '.')) => {
                    let e = self.while_(i + 1, |c| is_name(c) || matches!(c, '.' | '%'));
                    self.to(e, Number)
                }
                c if name(c) => {
                    let e = self.while_(i, name);
                    let w = self.word(i, e);
                    let next = self.after_space(e);
                    let tok = if self.c(e) == '(' {
                        Keyword
                    } else if w.starts_with("--") {
                        Text
                    } else if matches!(self.t[..i].iter().rev().find(|c| !c.is_whitespace()), Some('[')) {
                        Attr
                    } else if value {
                        if next == ':' { Prop } else { Number }
                    } else if depth > 0 && next == ':' {
                        Prop
                    } else {
                        Tag
                    };
                    self.to(e, tok)
                }
                '&' | '*' | '>' | '+' | '~' | '=' | '/' | '|' | '^' => self.eat(1, Op),
                _ => self.i += 1,
            }
        }
        self.i = end;
    }

    fn markdown(&mut self) {
        let len = self.t.len();
        while self.i < len {
            // One line at a time
            let eol = self.eol();
            let start = self.while_(self.i, |c| c == ' ' || c == '\t').min(eol);
            self.i = start;
            let table_head = {
                let next = self.while_(eol + 1, |c| c == ' ');
                self.c(start) == '|' && self.c(next) == '|' && matches!(self.after_space(next + 1), '-' | ':')
            };
            match self.c(start) {
                '#' if self.c(self.while_(start, |c| c == '#')) == ' ' => {
                    let e = self.while_(start, |c| c == '#');
                    self.to(e, Meta);
                    self.to(eol, Heading);
                    self.out[start..e].fill(Heading);
                }
                '`' | '~' if self.at("```") || self.at("~~~") => {
                    let fence = self.word(start, start + 3);
                    let info: String = self.word(start + 3, eol).trim().chars().take_while(|c| !c.is_whitespace() && *c != '{').collect();
                    self.eat(3, Meta);
                    self.to(eol, Text);
                    let body = (eol + 1).min(len);
                    let close = (body..len).find(|&j| self.t[j - 1] == '\n' && self.t[j..].starts_with(&fence.chars().collect::<Vec<_>>())).unwrap_or(len);
                    let id = crate::text::lang_named(&info);
                    if body < close {
                        let inner = match id {
                            Some(id) => highlight(id, &self.t[body..close]),
                            None => vec![Code; close - body],
                        };
                        self.out[body..close].copy_from_slice(&inner);
                    }
                    self.i = close;
                    let e = self.eol();
                    self.to(e, Meta);
                }
                '-' | '*' | '_' if self.word(start, eol).replace(' ', "").len() >= 3 && self.word(start, eol).replace(' ', "").chars().all(|c| c == self.c(start)) => self.to(eol, Punct),
                '|' if self.word(start, eol).chars().all(|c| matches!(c, '|' | '-' | ':' | ' ')) => self.to(eol, Meta),
                '>' => {
                    self.eat(1, Meta);
                    self.inline(eol, Quote)
                }
                _ if table_head => {
                    self.to(eol, Heading);
                }
                c => {
                    let digits = self.while_(start, |c| c.is_ascii_digit());
                    if matches!(c, '-' | '*' | '+') && self.c(start + 1) == ' ' {
                        self.eat(1, Meta);
                        if self.at(" [ ] ") || self.at(" [x] ") || self.at(" [X] ") {
                            self.i += 1;
                            self.eat(3, Number);
                        }
                    } else if digits > start && self.c(digits) == '.' {
                        self.to(digits + 1, Meta);
                    }
                    self.inline(eol, Text)
                }
            }
            self.i = eol.max(self.i).max(start) + 1;
        }
    }
    fn inline(&mut self, end: usize, plain: Tok) {
        let link = |x: &Self, from: usize| -> Option<(usize, usize)> {
            let close = (from..end).find(|&j| x.t[j] == ']')?;
            (x.c(close + 1) == '(').then(|| (close, (close..end).find(|&j| x.t[j] == ')').unwrap_or(end - 1)))
        };
        while self.i < end {
            let (i, c) = (self.i, self.t[self.i]);
            match c {
                '`' => {
                    let e = (i + 1..end).find(|&j| self.t[j] == '`');
                    self.eat(1, Meta);
                    if let Some(e) = e {
                        self.to(e, Code);
                        self.eat(1, Meta);
                    }
                }
                '*' | '_' if c == '*' || i == 0 || !is_name(self.t[i - 1]) || !is_name(self.c(i + 1)) => self.eat(1, Meta),
                '[' | '!' if (c == '[' && link(self, i).is_some()) || (self.at("![") && link(self, i + 1).is_some()) => {
                    let (_, close) = link(self, if c == '[' { i } else { i + 1 }).unwrap();
                    self.to(close + 1, Link)
                }
                'h' if self.at("https://") || self.at("http://") => {
                    let e = self.while_(i, |c| !c.is_whitespace() && !matches!(c, ')' | '>' | '"'));
                    self.to(e.min(end), Link)
                }
                '<' if self.c(i + 1).is_alphabetic() || self.c(i + 1) == '/' || self.c(i + 1) == '!' => {
                    let e = (i..end).find(|&j| self.t[j] == '>').map_or(end, |e| e + 1);
                    self.markup(e, false, 0)
                }
                '|' => self.eat(1, Meta),
                '&' if self.at("&nbsp;") => self.eat(6, Str),
                _ => self.eat(1, plain),
            }
        }
    }

    /// `true`, `12`, `"text"` or plain text, up to the end of the line or `stop`.
    fn scalar(&mut self, end: usize) {
        self.i = self.while_(self.i, |c| c == ' ' || c == '\t').min(end);
        let (c, all) = (self.c(self.i), self.word(self.i.min(end), end));
        let word = all.split(" #").next().unwrap_or("").trim();
        if c == '"' || c == '\'' {
            let e = self.string_end(false, end);
            self.to(e, Str)
        } else if matches!(word.to_lowercase().as_str(), "true" | "false" | "null" | "yes" | "no" | "on" | "off") || (!word.is_empty() && word.parse::<f64>().is_ok()) {
            self.eat(word.chars().count(), Number)
        }
    }
    fn yaml(&mut self) {
        // Indentation of the key that a block of text (`key: |`) belongs to
        let mut block: Option<usize> = None;
        while self.i < self.t.len() {
            let (line, eol) = (self.i, self.eol());
            self.i = self.while_(line, |c| c == ' ').min(eol);
            let indent = self.i - line;
            if self.i < eol {
                if block.is_some_and(|b| indent > b) {
                    self.i = eol + 1;
                    continue;
                } else {
                    block = None;
                }
            }
            if self.at("---") {
                self.to(eol, Meta)
            }
            while self.c(self.i) == '-' && matches!(self.c(self.i + 1), ' ' | '\n') && self.i < eol {
                self.eat(1, Punct);
                self.i = self.while_(self.i, |c| c == ' ');
            }
            // The key
            let quoted = matches!(self.c(self.i), '"' | '\'');
            let from = if quoted { self.string_end(false, eol) } else { self.i };
            if let Some(colon) = (from..eol).find(|&j| self.t[j] == ':' && (j + 1 == eol || self.t[j + 1] == ' ')).filter(|_| !matches!(self.c(self.i), '#' | '[' | '{')) {
                self.to(colon, Prop);
                self.eat(1, Punct);
            }
            self.i = self.while_(self.i, |c| c == ' ').min(eol);
            if matches!(self.c(self.i), '|' | '>') && self.i < eol {
                block = Some(indent);
                self.to(eol, Str)
            }
            if matches!(self.c(self.i), '[' | '{') {
                while self.i < eol {
                    match self.t[self.i] {
                        '[' | ']' | '{' | '}' | ',' => self.eat(1, Punct),
                        '"' | '\'' => {
                            let e = self.string_end(false, eol);
                            self.to(e, Str)
                        }
                        _ => {
                            let e = self.while_(self.i, |c| !matches!(c, ',' | ']' | '}' | '\n' | '"' | '\''));
                            if self.t[self.i..e.min(eol)].contains(&':') && self.t[self.i] != '$' {
                                let colon = self.while_(self.i, |c| c != ':');
                                self.i = self.while_(self.i, |c| c == ' ');
                                self.to(colon, Prop);
                                self.eat(1, Punct);
                            }
                            self.scalar(e.min(eol));
                            self.i = e.min(eol).max(self.i);
                        }
                    }
                }
            } else {
                self.scalar(eol);
            }
            if let Some(hash) = (self.i..eol).find(|&j| self.t[j] == '#' && (j == line || self.t[j - 1].is_whitespace())) {
                self.i = hash;
                self.to(eol, Comment);
            }
            self.i = eol + 1;
        }
    }
    fn toml(&mut self) {
        while self.i < self.t.len() {
            match self.t[self.i] {
                '#' => self.to(self.eol(), Comment),
                '[' if self.first() => self.to(self.eol(), Number),
                '"' | '\'' => {
                    let triple = self.at("\"\"\"") || self.at("'''");
                    let q = self.word(self.i, (self.i + 3).min(self.t.len()));
                    let e = if triple { self.find(&q, self.i + 3).map_or(self.t.len(), |e| e + 3) } else { self.string_end(false, self.t.len()) };
                    self.to(e, Str)
                }
                '[' | ']' => self.eat(1, Punct),
                c if is_name(c) => {
                    let e = self.while_(self.i, |c| is_name(c) || matches!(c, '-' | '.' | ':'));
                    let w = self.word(self.i, e);
                    self.to(e, if self.after_space(e) == '=' { Prop } else if w == "true" || w == "false" || w.starts_with(|c: char| c.is_ascii_digit()) { Number } else { Text })
                }
                _ => self.i += 1,
            }
        }
    }
    fn ini(&mut self) {
        let mut value = false;
        while self.i < self.t.len() {
            let (i, c) = (self.i, self.t[self.i]);
            if self.sol() {
                value = false;
            }
            if c.is_whitespace() {
                self.i += 1;
            } else if !value && matches!(c, '#' | ';' | '!') || value && matches!(c, '#' | ';') && self.c(i + 1).is_whitespace() {
                self.to(self.eol(), Comment)
            } else if !value && c == '[' {
                let e = self.while_(i, |c| c != ']' && c != '\n') + 1;
                self.to(e, Heading)
            } else if !value && (c == '=' || c == ':') {
                value = true;
                self.eat(1, Op)
            } else if !value {
                let e = if c == '"' { self.string_end(false, self.t.len()) } else { self.while_(i, |c| !c.is_whitespace() && c != '=' && c != ':') };
                self.to(e, Prop)
            } else if c == '"' || c == '\'' {
                let e = self.string_end(false, self.t.len());
                self.to(e, Str)
            } else if self.at("${") {
                let e = self.while_(i, |c| c != '}' && c != '\n') + 1;
                self.to(e, Prop)
            } else {
                let e = self.while_(i, |c| !c.is_whitespace() && !matches!(c, '"' | '\'' | '$')).max(i + 1);
                let w = self.word(i, e).to_lowercase();
                let n = self.while_(if c == '-' { i + 1 } else { i }, |c| c.is_ascii_digit() || c == '.');
                if matches!(w.as_str(), "true" | "false" | "yes" | "no" | "on" | "off" | "null" | "none") || (c == '-' || c.is_ascii_digit()) && !is_name(self.c(n)) {
                    self.to(e, Number)
                } else {
                    self.to(e, Text)
                }
            }
        }
    }
    fn csv(&mut self) {
        let head = self.word(0, self.eol());
        let sep = [',', '\t', ';', '|'].into_iter().rev().max_by_key(|&s| head.matches(s).count()).unwrap();
        let colors = [Prop, Str, Number, Type, Keyword, Func, Attr, Number];
        let (mut col, mut quoted) = (0, false);
        while self.i < self.t.len() {
            let c = self.t[self.i];
            if c == '"' {
                quoted = !quoted;
            }
            if c == '\n' && !quoted {
                col = 0;
                self.i += 1;
            } else if c == sep && !quoted {
                col += 1;
                self.eat(1, Punct);
            } else {
                self.eat(1, colors[col % colors.len()]);
            }
        }
    }
    fn log(&mut self) {
        while self.i < self.t.len() {
            let (i, c) = (self.i, self.t[self.i]);
            let bracket = (c == '[') as usize;
            let shape = |x: &Self, s: &str| s.chars().enumerate().all(|(n, p)| if p == 'd' { x.c(i + bracket + n).is_ascii_digit() } else if p == '-' { matches!(x.c(i + bracket + n), '-' | '/') } else { x.c(i + bracket + n) == p });
            if c.is_whitespace() {
                self.i += 1;
                continue;
            }
            let fresh = i == 0 || !is_name(self.t[i - 1]);
            if fresh && (shape(self, "dddd-dd-dd") || shape(self, "dd:dd:dd")) {
                let mut e = i + bracket;
                if shape(self, "dddd-dd-dd") {
                    e += 10;
                    if matches!(self.c(e), ' ' | 'T') && self.c(e + 1).is_ascii_digit() && self.c(e + 3) == ':' {
                        e = self.while_(e + 1, |c| c.is_ascii_digit() || matches!(c, ':' | '.' | ',' | 'Z'));
                    }
                } else {
                    e = self.while_(e, |c| c.is_ascii_digit() || matches!(c, ':' | '.' | ','));
                }
                if self.c(e) == ']' {
                    e += 1;
                }
                self.to(e, Comment);
                continue;
            }
            let from = i + bracket;
            let e = self.while_(from, is_name);
            let w = self.word(from, e).to_lowercase();
            let level = match w.as_str() {
                "fatal" | "critical" | "error" | "err" | "fail" | "failed" | "failure" | "severe" | "exception" => Some(Del),
                "warn" | "warning" => Some(Number),
                "info" | "notice" | "ok" | "success" | "passed" => Some(Add),
                "debug" | "trace" | "verbose" => Some(Keyword),
                _ => None,
            };
            if let Some(tok) = level.filter(|_| fresh) {
                self.to(if bracket > 0 && self.c(e) == ']' { e + 1 } else { e }, tok)
            } else if matches!(c, '"' | '\'') && self.t[i + 1..self.eol()].contains(&c) {
                let e = self.while_(i + 1, |x| x != c) + 1;
                self.to(e, Str)
            } else if c.is_alphabetic() && self.t[e..].starts_with(&[':', '/', '/']) {
                let e = self.while_(i, |c| !c.is_whitespace());
                self.to(e, Link)
            } else if c.is_ascii_digit() {
                let e = self.while_(i, |c| c.is_ascii_digit() || matches!(c, '.' | ':'));
                if is_name(self.c(e)) { let e = self.while_(e, is_name); self.to(e, Text) } else { self.to(e, Number) }
            } else if is_name(c) {
                let e = self.while_(i, |c| is_name(c) || matches!(c, '.' | '-'));
                if self.c(e) == '=' { self.to(e, Prop) } else { let e = self.while_(i, is_name); self.to(e, Text) }
            } else {
                self.i += 1;
            }
        }
    }
    fn diff(&mut self) {
        while self.i < self.t.len() {
            let tok = match self.t[self.i] {
                '+' => Add,
                '-' => Del,
                '@' => Meta,
                _ => Text,
            };
            self.to(self.eol(), tok);
            self.i += 1;
        }
    }
    fn ignore(&mut self) {
        while self.i < self.t.len() {
            match self.t[self.i] {
                '#' if self.sol() => self.to(self.eol(), Comment),
                '!' if self.sol() => self.eat(1, Del),
                '*' | '?' => self.eat(1, Keyword),
                '/' => self.eat(1, Punct),
                '\n' => self.i += 1,
                _ => self.eat(1, Str),
            }
        }
    }
    fn make(&mut self) {
        let words = ["include", "-include", "ifeq", "ifneq", "ifdef", "ifndef", "else", "endif", "define", "endef", "export", "unexport", "override", "vpath"];
        while self.i < self.t.len() {
            let (i, c) = (self.i, self.t[self.i]);
            if c.is_whitespace() {
                self.i += 1;
            } else if c == '#' {
                self.to(self.eol(), Comment)
            } else if c == '$' {
                let e = match self.c(i + 1) {
                    '(' => self.while_(i, |c| c != ')' && c != '\n') + 1,
                    '{' => self.while_(i, |c| c != '}' && c != '\n') + 1,
                    _ => i + 2,
                };
                self.to(e, Prop)
            } else if c == '"' || c == '\'' {
                let e = self.string_end(false, self.t.len());
                self.to(e, Str)
            } else if self.sol() {
                let e = self.while_(i, |c| is_name(c) || matches!(c, '.' | '/' | '-' | '%'));
                let w = self.word(i, e);
                let next = self.word(self.while_(e, |c| c == ' '), self.eol());
                let assigns = ["=", ":=", "::=", "?=", "+="].iter().any(|s| next.starts_with(s));
                self.to(e.max(i + 1), if words.contains(&w.as_str()) || w.starts_with('.') && !assigns { Keyword } else if assigns { Prop } else if next.contains(':') { Func } else { Text })
            } else if matches!(c, ':' | '=' | '?' | '+') {
                self.eat(1, if c == ':' || c == '=' || self.c(i + 1) == '=' { Op } else { Text })
            } else {
                let e = self.while_(i, |c| is_name(c) || matches!(c, '.' | '/' | '-')).max(i + 1);
                self.to(e, Text)
            }
        }
    }
    fn batch(&mut self) {
        let words = "if else for in do not exist defined goto call exit set setlocal endlocal shift pause echo off on cd chdir copy xcopy robocopy del erase move ren rename md mkdir rd rmdir start title type cls pushd popd equ neq lss leq gtr geq errorlevel nul";
        while self.i < self.t.len() {
            let (i, c) = (self.i, self.t[self.i]);
            let e = self.while_(i, |c| is_name(c) || matches!(c, '.' | '-'));
            let w = self.word(i, e).to_lowercase();
            if c.is_whitespace() {
                self.i += 1;
            } else if w == "rem" || (self.first() && self.at("::")) {
                self.to(self.eol(), Comment)
            } else if c == ':' && self.first() {
                let e = self.while_(i + 1, is_name);
                self.to(e, Prop)
            } else if c == '"' {
                let e = self.while_(i + 1, |c| c != '"' && c != '\n') + 1;
                self.to(e, Str)
            } else if c == '%' {
                let e = self.while_(self.while_(i, |c| c == '%'), |c| is_name(c) || matches!(c, '~' | ':'));
                self.to(if self.c(e) == '%' { e + 1 } else { e }, Prop)
            } else if words.split(' ').any(|k| k == w) {
                self.to(e, Keyword)
            } else if c == '/' {
                let e = self.while_(i + 1, |c| is_name(c) || c == '?');
                self.to(e, Attr)
            } else if !w.is_empty() {
                self.to(e, if w.chars().all(|c| c.is_ascii_digit()) { Number } else { Text })
            } else {
                self.eat(1, if matches!(c, '&' | '|' | '<' | '>' | '=' | '@') { Op } else { Text })
            }
        }
    }
    fn latex(&mut self) {
        while self.i < self.t.len() {
            match self.t[self.i] {
                '%' => self.to(self.eol(), Comment),
                '\\' => {
                    let e = self.while_(self.i + 1, |c| c.is_alphabetic()).max(self.i + 2);
                    self.to(e, Tag)
                }
                '$' => self.eat(1, Keyword),
                _ => self.i += 1,
            }
        }
    }
}
