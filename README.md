# Pulpit X

Aplikacja na Windows i Linuksa do prowadzenia własnego konta na X. Po lewej jest edytor posta ze sprawdzaniem pisowni i stylu, po prawej strona [x.com/home](https://x.com/home).

Logowanie odbywa się na stronie X. Hasło nie jest zapisywane przez Pulpit X. Gotowy tekst wstawiasz w pole posta przyciskiem **Wstaw do X** albo kopiujesz i wklejasz. Aplikacja nigdy nie publikuje za Ciebie.

## Co potrafi

- **Pisownia offline** – polski i angielski (Hunspell przez crate `spellbook` w Rust), własny słownik, „Ignoruj” do końca sesji.
- **Styl i interpunkcja** – lokalne reguły: podwójne spacje, spacja przed przecinkiem, brak spacji po znaku, powtórzone słowa, „!!!”, zdanie od małej litery, przecinek przed „że”, „który”, „ale”. To podpowiedzi, nie pełna korekta gramatyczna.
- **Licznik jak na X** – oficjalna biblioteka `twitter-text`: link = 23 znaki, emoji = 2.
- **Limit Premium** – w ustawieniach zmienisz limit z 280 na 25 000 znaków. Obejmuje też dzielenie na wątek.
- **Podgląd posta** – przybliżony wygląd na X: łamanie linii, skrócone linki, wyróżnione konta i hashtagi, „Pokaż więcej”.
- **Wątek** – dzieli długi tekst na posty (najchętniej po końcu zdania), opcjonalnie z numeracją `1/n`. Linia z samym `---` wymusza podział. „Wstaw następny” dodaje posty do X po kolei i zaznacza, które już tam są.
- **Wstaw do X** – wkleja tekst w pole posta w widoku X (Ctrl+Shift+Enter). Gdy pole jest zajęte, program najpierw pyta. Publikujesz sam.
- **Grafiki** – do 4 plików JPG, PNG, WEBP lub GIF na post, z dysku albo ze schowka (Ctrl+V). Widać je w podglądzie, zapisują się ze szkicem i trafiają do X razem z tekstem. W wątku należą do pierwszego posta.
- **Szkice** – wczytany szkic zapisuje się w miejscu (Ctrl+S) albo jako nowy. Szkice można przypinać, oznaczać etykietami i przeszukiwać. „Wyczyść” i wczytanie innego szkicu najpierw chowają bieżący tekst, a „Cofnij” go przywraca. Limit to 200 szkiców; przypięte nie są usuwane automatycznie.
- **Szablony i hashtagi** – zapisane fragmenty wstawiane w miejscu kursora.
- **Kalendarz i przypomnienia** – widok tygodnia lub listy, powiadomienie o wybranej porze i status „opublikowany”. Przypomnienie zostaje też w oknie, aż je zamkniesz. Gdy okno jest ukryte, może przyjść do minuty później.
- **Praca w zasobniku** – po włączeniu w ustawieniach zamknięcie okna chowa program obok zegara, a „Zakończ” w menu ikony go wyłącza. Osobno można włączyć start razem z systemem.
- **Kopia zapasowa** – szkice, słownik, szablony i przypomnienia w pliku JSON w folderze Pobrane. Program sam zapisuje też kopię każdego dnia i trzyma ostatnie 7. Wczytanie kopii niczego nie kasuje. Kopia nie zawiera plików grafik.
- **Asystent AI (opcjonalny)** – skraca tekst, proponuje pierwsze zdania i poprawia język. Domyślnie wyłączony. Działa z lokalną Ollamą albo z Claude na Twój klucz API.
- **Regulowany panel** – przeciągnij krawędź edytora (dwuklik przywraca 440 px, strzałki też działają).
- Linki spoza x.com otwierają się w przeglądarce systemowej.

Skróty: Ctrl+Enter kopiuje, Ctrl+Shift+Enter wstawia do X, Ctrl+S zapisuje szkic.

## Bezpieczeństwo

- Widok x.com (`x-home`) nie ma żadnych uprawnień Tauri, a każda komenda aplikacji sprawdza, czy wywołał ją edytor (`main`).
- Widok X tworzy i układa Rust (`src-tauri/src/timeline.rs`); frontend nie ma uprawnień do tworzenia webview.
- Przed wstawieniem tekstu program sprawdza, czy w widoku nadal jest x.com.
- Szkice, przypomnienia i kopie automatyczne są zwykłym, niezaszyfrowanym tekstem na dysku. Kto ma dostęp do Twojego konta w systemie, może je przeczytać. Kopie automatyczne leżą w folderze danych programu, w `kopie` (przycisk „Otwórz folder kopii”).
- Asystent AI dostaje tekst dopiero po kliknięciu jego przycisku. Ollama działa lokalnie (poza modelami „cloud”, przy których program ostrzega), a przy Claude treść posta trafia do Anthropic, które dla tego modelu wymaga przechowywania danych przez 30 dni. Klucz API leży w magazynie haseł systemu i nie trafia do kopii.
- Uszkodzony zapis nie jest nadpisywany: program odkłada oryginał, ostrzega i wstrzymuje kopie automatyczne do Twojej decyzji.
- Nawigacja poza x.com/twitter.com (oraz strony logowania Google i Apple) trafia do przeglądarki systemowej; schematy lokalne (np. `file:`) są blokowane.

## Uruchomienie

```bash
npm install
npm run check        # ESLint + tsc + testy frontendu (Vitest) + testy Rust
npm run tauri dev
```

Przy pierwszym starcie Rust kompiluje program. Potem otwiera się okno Pulpit X.

Inne polecenia:

```bash
npm test             # testy frontendu
npm run test:rust    # testy Rust (wcześniej raz `npm run build`, bo Rust potrzebuje folderu dist)
npm run lint         # ESLint
npm run tauri build  # paczki w src-tauri/target/release/bundle/ (Windows: nsis; Linux: deb, rpm, appimage)
```

### Linux

Wymagane pakiety (Debian/Ubuntu/Mint), Rust (`rustup`) i Node 22:

```bash
sudo apt install libwebkit2gtk-4.1-dev build-essential libssl-dev libxdo-dev libayatana-appindicator3-dev librsvg2-dev libdbus-1-dev patchelf git
```

`npm run tauri build` tworzy `.deb`, `.rpm` i `.AppImage` (ustawienia w `src-tauri/tauri.linux.conf.json`).

Do odtwarzania wideo w X potrzebny jest GStreamer:

```bash
sudo apt install gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-libav
```

Gotowe paczki są w [GitHub Releases](https://github.com/zetmar-collab/PulpitX/releases).

## Słowniki

Słowniki są w `src-tauri/dictionaries/` i są wkompilowane w program: polski (Hunspell, licencja MPL-2.0 / LGPL-3.0 / GPL-3.0) i angielski (MIT / BSD). Teksty licencji leżą obok plików i trafiają do instalatora. Własne słowa, szkice i ustawienia zostają w tej aplikacji, na tym komputerze.

## Licencja

Kod Pulpitu X jest na licencji [MIT](LICENSE). Słowniki mają własne licencje, opisane w sekcji [Słowniki](#słowniki).
