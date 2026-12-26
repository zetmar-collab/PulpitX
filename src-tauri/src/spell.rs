//! Sprawdzanie pisowni offline (Hunspell przez crate `spellbook`).
//!
//! Zastępuje nspell w Web Workerze: polski słownik ładuje się w ~70 ms i zajmuje
//! kilkadziesiąt MB zamiast ~5 s i ~490 MB.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use serde::Deserialize;
use spellbook::Dictionary;
use tauri::{State, Webview};

use crate::ensure_main;

const PL_AFF: &str = include_str!("../dictionaries/pl.aff");
const PL_DIC: &str = include_str!("../dictionaries/pl.dic");
const EN_AFF: &str = include_str!("../dictionaries/en.aff");
const EN_DIC: &str = include_str!("../dictionaries/en.dic");

const MAX_WORDS: usize = 600;
const MAX_WORD_LEN: usize = 64;
const MAX_SUGGESTIONS: usize = 6;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Lang {
    Pl,
    En,
    Both,
}

#[derive(Default)]
pub struct Engines {
    pl: OnceLock<Result<Dictionary, String>>,
    en: OnceLock<Result<Dictionary, String>>,
    cache: Mutex<HashMap<(Lang, String), Vec<String>>>,
}

impl Engines {
    fn polish(&self) -> Result<&Dictionary, String> {
        self.pl
            .get_or_init(|| Dictionary::new(PL_AFF, PL_DIC).map_err(|e| format!("Słownik polski: {e}")))
            .as_ref()
            .map_err(Clone::clone)
    }

    fn english(&self) -> Result<&Dictionary, String> {
        self.en
            .get_or_init(|| Dictionary::new(EN_AFF, EN_DIC).map_err(|e| format!("Słownik angielski: {e}")))
            .as_ref()
            .map_err(Clone::clone)
    }

    fn dictionaries(&self, lang: Lang) -> Result<Vec<&Dictionary>, String> {
        Ok(match lang {
            Lang::Pl => vec![self.polish()?],
            Lang::En => vec![self.english()?],
            Lang::Both => vec![self.polish()?, self.english()?],
        })
    }

    pub fn warm(&self) -> Result<(), String> {
        self.polish()?;
        self.english()?;
        Ok(())
    }

    fn suggestions(&self, dicts: &[&Dictionary], lang: Lang, word: &str) -> Vec<String> {
        let key = (lang, word.to_string());
        if let Some(hit) = self.cache.lock().unwrap_or_else(|e| e.into_inner()).get(&key) {
            return hit.clone();
        }
        let lists: Vec<Vec<String>> = dicts
            .iter()
            .map(|dict| {
                let mut out = Vec::new();
                dict.suggest(word, &mut out);
                out
            })
            .collect();
        let merged = merge_suggestions(&lists, MAX_SUGGESTIONS);
        let mut cache = self.cache.lock().unwrap_or_else(|e| e.into_inner());
        if cache.len() > 4000 {
            cache.clear();
        }
        cache.insert(key, merged.clone());
        merged
    }

    /// Dla każdego słowa: czy jest poprawne. Szybkie, bo nie liczy podpowiedzi.
    pub fn check(&self, words: &[String], lang: Lang) -> Result<Vec<bool>, String> {
        if words.len() > MAX_WORDS {
            return Err("Za dużo słów naraz.".into());
        }
        let dicts = self.dictionaries(lang)?;
        Ok(words
            .iter()
            .map(|word| word.chars().count() > MAX_WORD_LEN || dicts.iter().any(|d| d.check(word)))
            .collect())
    }

    /// Podpowiedzi dla jednego słowa. Dla polskiego to zwykle 0,1–0,2 s.
    pub fn suggest(&self, word: &str, lang: Lang) -> Result<Vec<String>, String> {
        if word.chars().count() > MAX_WORD_LEN {
            return Ok(Vec::new());
        }
        let dicts = self.dictionaries(lang)?;
        Ok(self.suggestions(&dicts, lang, word))
    }
}

/// Łączy listy podpowiedzi, bez powtórzeń (bez względu na wielkość liter).
pub fn merge_suggestions(lists: &[Vec<String>], max: usize) -> Vec<String> {
    let mut seen = Vec::<String>::new();
    let mut out = Vec::new();
    for item in lists.iter().flatten() {
        let key = item.to_lowercase();
        if seen.contains(&key) {
            continue;
        }
        seen.push(key);
        out.push(item.clone());
        if out.len() >= max {
            break;
        }
    }
    out
}

#[tauri::command(async)]
pub fn spell_warm(webview: Webview, engines: State<'_, Engines>) -> Result<(), String> {
    ensure_main(&webview)?;
    engines.warm()
}

#[tauri::command(async)]
pub fn spell_check(
    webview: Webview,
    engines: State<'_, Engines>,
    words: Vec<String>,
    lang: Lang,
) -> Result<Vec<bool>, String> {
    ensure_main(&webview)?;
    engines.check(&words, lang)
}

#[tauri::command(async)]
pub fn spell_suggest(
    webview: Webview,
    engines: State<'_, Engines>,
    word: String,
    lang: Lang,
) -> Result<Vec<String>, String> {
    ensure_main(&webview)?;
    engines.suggest(&word, lang)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(list: &[&str]) -> Vec<String> {
        list.iter().map(|w| w.to_string()).collect()
    }

    #[test]
    fn polish_words_and_suggestions() {
        let engines = Engines::default();
        let result = engines
            .check(&words(&["zażółć", "gęślą", "jaźń", "dzienkuje"]), Lang::Pl)
            .unwrap();
        assert_eq!(result, [true, true, true, false]);
        let suggested = engines.suggest("dzienkuje", Lang::Pl).unwrap();
        assert!(suggested.contains(&"dziękuje".to_string()));
        assert!(suggested.len() <= MAX_SUGGESTIONS);
    }

    #[test]
    fn both_languages_accept_either() {
        let engines = Engines::default();
        let result = engines.check(&words(&["hello", "kot", "spelinng"]), Lang::Both).unwrap();
        assert_eq!(result, [true, true, false]);
        assert_eq!(engines.check(&words(&["żółw"]), Lang::En).unwrap(), [false]);
    }

    #[test]
    fn merge_removes_case_duplicates() {
        let merged = merge_suggestions(
            &[words(&["Kraków", "krakus"]), words(&["kraków", "Krak"])],
            3,
        );
        assert_eq!(merged, words(&["Kraków", "krakus", "Krak"]));
    }

    #[test]
    fn too_many_words_are_an_error_not_correct() {
        let engines = Engines::default();
        assert!(engines.check(&vec!["qqqzz".to_string(); MAX_WORDS + 1], Lang::En).is_err());
    }
}
