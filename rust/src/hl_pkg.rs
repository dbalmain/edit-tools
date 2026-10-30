//! The highlight package: leaf defaults, opt-in backgrounds, and context overrides.

use std::collections::{HashMap, HashSet};
use std::fmt;

use serde::Deserialize;

const FORMAT: &str = "et-highlight/1";

#[derive(Debug)]
pub struct LoadError(String);

impl fmt::Display for LoadError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.0)
    }
}

impl std::error::Error for LoadError {}

#[derive(Debug, Deserialize)]
#[serde(try_from = "String")]
struct PackageFormat;

impl TryFrom<String> for PackageFormat {
    type Error = String;

    fn try_from(found: String) -> Result<Self, Self::Error> {
        if found == FORMAT {
            Ok(Self)
        } else {
            Err(format!(
                "unknown package format `{found}`; expected `{FORMAT}`"
            ))
        }
    }
}

#[derive(Debug, Deserialize)]
struct RawContextRule {
    parent: Option<String>,
    field: Option<String>,
    parent_field: Option<String>,
    #[serde(rename = "type")]
    kind: Option<String>,
    ancestor: Option<String>,
    /// Set of allowed first source bytes, written as one ASCII character each.
    /// Empty and non-ASCII are refused in [`parse_first`].
    first: Option<String>,
    scope: String,
}

#[derive(Debug)]
pub struct ContextRule {
    pub parent: Option<String>,
    pub field: Option<String>,
    pub parent_field: Option<String>,
    pub kind: Option<String>,
    pub ancestor: Option<String>,
    /// ASCII bytes. `None` means the row does not look at the source.
    pub first: Option<Vec<u8>>,
    pub scope: String,
}

#[derive(Debug, Deserialize)]
#[serde(try_from = "RawPackage")]
pub struct Package {
    pub scopes: HashSet<String>,
    pub leaf: HashMap<String, String>,
    pub background: HashMap<String, String>,
    pub context: Vec<ContextRule>,
}

#[derive(Deserialize)]
struct RawPackage {
    #[serde(rename = "format")]
    _format: PackageFormat,
    scopes: HashSet<String>,
    #[serde(default)]
    keyword: Vec<String>,
    #[serde(default)]
    operator: Vec<String>,
    #[serde(default)]
    punctuation: Vec<String>,
    #[serde(default)]
    leaf: HashMap<String, String>,
    #[serde(default)]
    background: HashMap<String, String>,
    #[serde(default)]
    context: Vec<RawContextRule>,
}

impl TryFrom<RawPackage> for Package {
    type Error = String;

    fn try_from(raw: RawPackage) -> Result<Self, Self::Error> {
        validate_scope_prefixes(&raw.scopes)?;

        let mut leaf = raw.leaf;
        for (scope, kinds) in [
            ("keyword", raw.keyword),
            ("operator", raw.operator),
            ("punctuation", raw.punctuation),
        ] {
            for kind in kinds {
                leaf.insert(kind, scope.to_owned());
            }
        }

        for scope in leaf
            .values()
            .chain(raw.background.values())
            .chain(raw.context.iter().map(|rule| &rule.scope))
        {
            if !raw.scopes.contains(scope) {
                return Err(format!("emitted scope `{scope}` is not in `scopes`"));
            }
        }

        let mut context = Vec::with_capacity(raw.context.len());
        for (index, rule) in raw.context.into_iter().enumerate() {
            let first = match rule.first.as_deref() {
                Some(raw) => Some(
                    parse_first(raw).map_err(|error| format!("context row {index}: {error}"))?,
                ),
                None => None,
            };
            context.push(ContextRule {
                parent: rule.parent,
                field: rule.field,
                parent_field: rule.parent_field,
                kind: rule.kind,
                ancestor: rule.ancestor,
                first,
                scope: rule.scope,
            });
        }

        Ok(Self {
            scopes: raw.scopes,
            leaf,
            background: raw.background,
            context,
        })
    }
}

/// `raw` is the set, one ASCII character per allowed byte. A non-empty check
/// is the whole bound: there is no length, prefix, or pattern to validate.
fn parse_first(raw: &str) -> Result<Vec<u8>, String> {
    if raw.is_empty() {
        return Err("`first` must be a non-empty set of ASCII bytes".to_owned());
    }
    let mut bytes = Vec::with_capacity(raw.len());
    for ch in raw.chars() {
        if !ch.is_ascii() {
            return Err("`first` must contain only ASCII bytes".to_owned());
        }
        let mut encoded = [0; 1];
        ch.encode_utf8(&mut encoded);
        bytes.push(encoded[0]);
    }
    Ok(bytes)
}

fn validate_scope_prefixes(scopes: &HashSet<String>) -> Result<(), String> {
    for scope in scopes {
        if let Some((prefix, _)) = scope.rsplit_once('.') {
            if !scopes.contains(prefix) {
                return Err(format!(
                    "dotted scope `{scope}` requires prefix `{prefix}` in `scopes`"
                ));
            }
        }
    }
    Ok(())
}

impl Package {
    pub fn load(raw: &str) -> Result<Self, LoadError> {
        serde_json::from_str(raw).map_err(|error| LoadError(error.to_string()))
    }

    pub(crate) fn empty() -> Self {
        Self {
            scopes: HashSet::new(),
            leaf: HashMap::new(),
            background: HashMap::new(),
            context: Vec::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn load(raw: serde_json::Value) -> Result<Package, LoadError> {
        Package::load(&raw.to_string())
    }

    #[test]
    fn loads_the_json_package_from_the_design() {
        let raw = include_str!("../../packages/json.highlight.json");
        let package = Package::load(raw).expect("shipped JSON package loads");
        assert!(package.scopes.contains("string.escape"));
        assert_eq!(package.leaf["string_content"], "string");
        assert_eq!(package.context.len(), 2);
        assert_eq!(package.context[0].parent.as_deref(), Some("string"));
        assert_eq!(package.context[0].field, None);
        assert_eq!(package.context[0].parent_field.as_deref(), Some("key"));
        assert_eq!(package.context[0].kind.as_deref(), Some("string_content"));
        assert_eq!(package.context[0].ancestor, None);
        assert_eq!(package.context[0].first, None);
        assert_eq!(package.context[1].kind.as_deref(), Some("\""));
        assert_eq!(package.context[1].scope, "property");
    }

    #[test]
    fn refuses_an_unknown_package_format() {
        let error = Package::load(r#"{"format":"et-highlight/2","scopes":[]}"#)
            .expect_err("future package must be refused");
        assert!(
            error
                .to_string()
                .contains("unknown package format `et-highlight/2`; expected `et-highlight/1`"),
            "{error}"
        );
    }

    #[test]
    fn expands_sugar_in_order_with_later_lists_winning() {
        let package = load(serde_json::json!({
            "format": FORMAT,
            "scopes": ["base", "keyword", "operator", "punctuation"],
            "keyword": ["shared"],
            "operator": ["shared"],
            "punctuation": ["shared"],
            "leaf": { "shared": "base" }
        }))
        .expect("package loads");
        assert_eq!(package.leaf["shared"], "punctuation");
    }

    #[test]
    fn preserves_context_order() {
        let package = load(serde_json::json!({
            "format": FORMAT,
            "scopes": ["first", "second"],
            "context": [
                { "type": "name", "scope": "first" },
                { "type": "name", "scope": "second" }
            ]
        }))
        .expect("package loads");
        assert_eq!(package.context[0].scope, "first");
        assert_eq!(package.context[1].scope, "second");
    }

    #[test]
    fn refuses_every_kind_of_unlisted_emitted_scope() {
        for field in [
            "leaf",
            "background",
            "keyword",
            "operator",
            "punctuation",
            "context",
        ] {
            let mut raw = serde_json::json!({
                "format": FORMAT,
                "scopes": ["listed"]
            });
            raw[field] = match field {
                "leaf" => serde_json::json!({ "name": "missing" }),
                "background" => serde_json::json!({ "wrapper": "missing" }),
                "context" => serde_json::json!([{ "type": "name", "scope": "missing" }]),
                _ => serde_json::json!(["name"]),
            };
            let error = load(raw).expect_err("unlisted emitted scope must be refused");
            let missing = match field {
                "leaf" | "background" | "context" => "missing",
                other => other,
            };
            assert!(
                error
                    .to_string()
                    .contains(&format!("emitted scope `{missing}` is not in `scopes`")),
                "{field}: {error}"
            );
        }
    }

    #[test]
    fn accepts_only_complete_dotted_scope_prefix_chains() {
        load(serde_json::json!({
            "format": FORMAT,
            "scopes": ["string", "string.escape", "string.escape.unicode"]
        }))
        .expect("complete prefix chain loads");

        let error = load(serde_json::json!({
            "format": FORMAT,
            "scopes": ["string", "string.escape.unicode"]
        }))
        .expect_err("missing immediate prefix must be refused");
        assert!(
            error.to_string().contains(
                "dotted scope `string.escape.unicode` requires prefix `string.escape` in `scopes`"
            ),
            "{error}"
        );
    }

    #[test]
    fn loads_a_first_byte_set_as_ascii_bytes() {
        let package = load(serde_json::json!({
            "format": FORMAT,
            "scopes": ["string", "number"],
            "context": [
                { "type": "literal", "first": "'", "scope": "string" },
                { "type": "literal", "first": "0123456789.", "scope": "number" }
            ]
        }))
        .expect("package loads");
        assert_eq!(package.context[0].first.as_deref(), Some(&[b'\''][..]));
        assert_eq!(
            package.context[1].first.as_deref(),
            Some(&b"0123456789."[..])
        );
    }

    #[test]
    fn refuses_an_empty_or_non_ascii_first_byte_set() {
        let cases = [
            (
                "",
                "context row 0: `first` must be a non-empty set of ASCII bytes",
            ),
            ("é", "context row 1: `first` must contain only ASCII bytes"),
            (
                "aéb",
                "context row 0: `first` must contain only ASCII bytes",
            ),
        ];
        for (index, (first, needle)) in cases.iter().enumerate() {
            let mut rows = vec![
                serde_json::json!({ "type": "literal", "first": "'", "scope": "string" }),
                serde_json::json!({ "type": "literal", "first": "1", "scope": "number" }),
            ];
            let row = if index == 1 { 1 } else { 0 };
            rows[row]["first"] = serde_json::Value::String((*first).to_owned());
            let error = load(serde_json::json!({
                "format": FORMAT,
                "scopes": ["string", "number"],
                "context": rows
            }))
            .expect_err("bad first-byte set must be refused");
            assert!(error.to_string().contains(needle), "{first:?}: {error}");
        }
    }

    #[test]
    fn refuses_a_first_byte_set_that_is_not_a_string() {
        for first in [serde_json::json!(["'"]), serde_json::json!(39)] {
            let error = load(serde_json::json!({
                "format": FORMAT,
                "scopes": ["string"],
                "context": [{ "type": "literal", "first": first, "scope": "string" }]
            }))
            .expect_err("non-string first-byte set must be refused");
            assert!(
                error.to_string().contains("expected a string"),
                "{first}: {error}"
            );
        }
    }
}
