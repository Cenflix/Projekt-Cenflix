# Seriale w serwisach

Samoaktualizująca się baza seriali dostępnych w polskich serwisach streamingowych
(Netflix, HBO Max, Disney+, Prime Video, SkyShowtime, Apple TV+) z jakością wideo,
ścieżkami audio, napisami, długością odcinków i dostępnością na świecie.

## Jak to działa

| Miejsce | Co tam jest |
|---|---|
| **Kod** (ten folder) | skrypty, szablon strony, ustawienia |
| **`.github/workflows/aktualizacja-seriali.yml`** (w głównym katalogu repo) | harmonogram – GitHub wymaga, żeby leżał tam, a nie w tym folderze |
| **Actions** | co 2 dni GitHub sam uruchamia aktualizację |
| **Releases → „dane-seriali”** | `seriale.html` (strona do pobrania), `seriale.db` (baza), comiesięczne kopie |

Każde uruchomienie:
1. pobiera ostatnią bazę z Releases,
2. pyta Streaming Availability API o **zmiany** od ostatniej aktualizacji (nowe seriale,
   nowe sezony, usunięte, zmienione audio/napisy/jakość, zapowiedzi),
3. uzupełnia dane z TMDB (długości odcinków, polskie opisy, dostępność na świecie),
4. generuje od nowa `seriale.html` i podmienia pliki w Releases.

Pełne pobranie całego katalogu robi się samo przy pierwszym uruchomieniu, a potem co 60 dni
(albo gdy aktualizacje nie działały dłużej niż 30 dni).

## Pierwsze uruchomienie

1. **Settings → Secrets and variables → Actions → New repository secret** – dodaj:
   - `SA_API_KEY` – klucz z developers.movieofthenight.com
   - `TMDB_API_KEY` – klucz z themoviedb.org (Ustawienia → API; krótki „API Key” albo długi „Read Access Token”)
2. **Actions → Aktualizacja bazy seriali → Run workflow** (tryb `auto`).
3. Po kilku minutach strona będzie w **Releases → dane-seriali → seriale.html**.

## Limit zapytań

W `config.json` ustawiony jest twardy limit **900 zapytań miesięcznie** do Streaming Availability.
Po jego osiągnięciu skrypt zapisuje postęp i kończy; resztę dokończy w kolejnym miesiącu.
Przewidywane zużycie: ok. 300 przy pierwszym pobraniu, potem ok. 150–350 miesięcznie.
Zużycie widać w podsumowaniu każdego uruchomienia (zakładka Actions). TMDB nie ma limitu miesięcznego.

## Tryby ręcznego uruchomienia

| Tryb | Co robi | Zużywa limit? |
|---|---|---|
| `auto` | to, co trzeba (domyślnie) | tak |
| `zmiany` | tylko zmiany od ostatniego razu | tak, mało |
| `pelne` | wymusza pełne pobranie katalogu | tak, ok. 300 |
| `tmdb` | tylko dane z TMDB | nie |
| `tylko_strona` | tylko generuje stronę od nowa (np. po zmianie szablonu) | nie |

## Sezony, odcinki i premiery

Z TMDB pobieramy też liczbę odcinków w każdym sezonie, daty premier odcinków i status serialu
(w emisji / zakończony) – tabele `sezony` i `emisja`. Na stronie każdy serial ma pola `sz` (odcinki w sezonach),
`pr` (nadchodzące premiery: sezon, odcinek, data) i `st` (`e` = w emisji, `k` = zakończony).
Seriale w emisji są odświeżane co `tmdb_odswiezanie_w_emisji_co_dni` (domyślnie 7), pozostałe co 30 dni.

**Jednorazowo po wprowadzeniu tej zmiany** uruchom workflow w trybie `tmdb` dwa razy (jedno uruchomienie
pobiera do 3000 seriali). Tryb `tmdb` nie zużywa limitu Streaming Availability.

## Granica wiekowa

Oznaczenia wiekowe pochodzą z TMDB (`content_ratings`) i są zapisywane w tabeli `wiek`
w skali 0 / 7 / 12 / 16 / 18. Najpierw brane jest oznaczenie polskie; gdy go nie ma –
niemieckie, brytyjskie, holenderskie, a na końcu amerykańskie. Symbole spoza polskiej skali
są zaokrąglane w górę (np. FSK 6 → 7+, TV-14 → 16+, BBFC 15 → 16+). Seriale bez żadnego
oznaczenia mają `a: null` i w katalogu są widoczne tylko wtedy, gdy suwak wieku obejmuje
cały zakres.

Seriale pobrane wcześniej uzupełniają się same przy najbliższym uruchomieniu z kluczem TMDB
(jedno lekkie zapytanie na serial, limit `tmdb_wiek_max_na_uruchomienie`). Zużywa to tylko
TMDB, nie limit Streaming Availability – wystarczy tryb `tmdb`.

## Zmiana ustawień (`config.json`)

- `serwisy` – lista serwisów. Podsumowanie uruchomienia pokazuje wszystkie serwisy, które API obsługuje w Polsce.
- `limit_zapytan_miesiecznie` – twardy limit zapytań.
- `pelne_odswiezenie_co_dni` – jak często robić pełne pobranie.
- `gemini_api_url` – adres usługi Gemini API na Renderze; uzupełnij po jej utworzeniu. To publiczny adres, nie klucz API.

## Ceny planów w porównywarce

Ceny używane przez kalkulator na stronie GitHub Pages znajdują się w `plany.json`.
Plik został przepisany z `Plany_Streamingowe.xlsx`; arkusz nie zawiera daty
weryfikacji, więc strona pokazuje tę informację jako brakującą. Zmiana `plany.json`
uruchamia workflow, który generuje i publikuje stronę bez pobierania danych katalogowych.

## Zmiana nazwy folderu

Jeśli zmienisz nazwę folderu `baza-seriali`, zmień też `FOLDER:` na górze pliku `.github/workflows/aktualizacja-seriali.yml`.

## Uruchomienie na własnym komputerze (opcjonalnie)

```
cd baza-seriali
export SA_API_KEY=...  TMDB_API_KEY=...
python skrypty/aktualizuj.py
python skrypty/generuj_strone.py
```

## Strona na Renderze i GitHub Pages

Aktualna strona działa jako Render Static Site pod adresem **https://cenflix-pages.onrender.com**.
Workflow publikuje wygenerowaną stronę także na GitHub Pages: **https://cenflix.github.io/Projekt-Cenflix/**.
Źródłem obu wersji jest `baza-seriali/szablon/strona.html`, a gotowe pliki trafiają do folderu `_site`.
Workflow publikuje zawartość `_site` do gałęzi `render-site`; Render automatycznie wdraża tę gałąź.

Każde uruchomienie workflow publikuje `seriale.html` jako `index.html`, `login.html` oraz `rejestracja.html`.
Zmiany szablonu, formularzy i `config.json` uruchamiają publikację strony bez aktualizacji katalogu ani zużycia limitu API.
Pliki w Releases zostają bez zmian.

**Jednorazowo:** Settings → Pages → Build and deployment → Source: **GitHub Actions**,
potem Actions → Aktualizacja bazy seriali → Run workflow (tryb `tylko_strona`).

### Rekomendacje Gemini

Przycisk „Gemini” w prawym dolnym rogu panelu filtrów zamienia filtry na pole „Opisz, czego szukasz”.
Strona wysyła opis do `POST /api/gemini/parse` (opis → filtry: gatunki, rodzaj, wiek, ocena, długość,
słowa kluczowe), wybiera z całego katalogu do 300 kandydatów i prosi `POST /api/gemini/search` o ich
ułożenie. Gdy usługa nie ma jeszcze `/parse` (stara wersja), strona pomija krok 1. Zwykła wyszukiwarka
nie korzysta z Gemini.

### Usługa Gemini

Wyszukiwanie Gemini na stronie Rendera korzysta z osobnej usługi Web Service uruchamianej przez
`App/gemini-api/server.js`. Instrukcja wdrożenia i wymagane zmienne (`GEMINI_API_KEY`,
`FRONTEND_ORIGIN`) znajdują się w [README aplikacji](../App/src/README.md).
Po utworzeniu usługi wpisz jej publiczny adres w `gemini_api_url` w tym pliku i wypchnij zmianę.
Workflow wygeneruje wtedy stronę skonfigurowaną do używania Gemini. Klucz Gemini ustawiaj wyłącznie
w zmiennych środowiskowych usługi Render — nigdy w repozytorium.

Logowanie i rejestracja obsługuje [Supabase](https://supabase.com) (darmowy plan). Dopóki `supabase` w
`config.json` jest puste, odnośniki do kont są ukryte. Display name i opcjonalny telefon trafiają do metadanych
użytkownika; telefon nie jest weryfikowany, a potwierdzenie hasła służy wyłącznie walidacji formularza.
W pliku pobranym z Releases i otwartym z dysku funkcje konta są ukryte.

### Konfiguracja Supabase (jednorazowo)

1. Załóż konto i nowy projekt na supabase.com (region np. Frankfurt).
2. W ustawieniach **Authentication** włącz dostawcę **Email** i **Allow new users to sign up**,
   a następnie wyłącz **Confirm email**. Formularz blokuje wysłanie rejestracji, jeśli potwierdzanie
   e-maila jest nadal włączone.
3. **Authentication → URL Configuration → Site URL**: `https://cenflix.github.io/Projekt-Cenflix/`.
   Dodaj ten adres także do dozwolonych przekierowań.
4. **Project Settings → API** (lub **API Keys**): skopiuj **Project URL** i klucz publiczny
   (**publishable** albo **anon public** – NIE `service_role`/`secret`) i wpisz do `config.json`:
   ```json
   "supabase": {"url": "https://xxxx.supabase.co", "klucz": "sb_publishable_..."}
   ```
   Ten klucz jest z założenia publiczny i trafia do kodu strony. Klucza `service_role`/`secret` nigdy nie wpisuj.
5. Uruchom workflow w trybie `tylko_strona` (albo wypchnij zmianę szablonu, aby uruchomić publikację strony).

## Źródła danych i regulamin

- Dostępność, jakość, audio i napisy: [Streaming Availability API by Movie of the Night](https://www.movieofthenight.com/about/api).
  Regulamin zabrania udostępniania samej bazy innym firmom/platformom – dlatego repozytorium jest prywatne.
- Długości odcinków, opisy i dostępność na świecie: [TMDB](https://www.themoviedb.org/) (dane o dostępności: JustWatch).
  *This product uses the TMDB API but is not endorsed or certified by TMDB.* Darmowy klucz TMDB – tylko do użytku niekomercyjnego.
- „Polskie audio” może oznaczać dubbing albo lektora – źródła tego nie rozróżniają.
