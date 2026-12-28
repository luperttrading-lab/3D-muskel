# MuscleAtlas 3D

Web-App, in der ein realistischer 3D-Avatar aus deinem eigenen Training entsteht. Jeder abgeschlossene Satz
verändert sofort die beteiligten Muskeln (Pump, Glühen, Kamerafahrt). Daraus wächst langfristig Muskelmasse,
die bei Pausen langsam abbaut und beim Wiedereinstieg über das Muskelgedächtnis schneller zurückkommt.
Alle 34 Muskeln werden **links und rechts getrennt** berechnet (68 Einheiten).

Der Start ist ein **untrainierter Durchschnittskörper**, Mann wie Frau: kein Sixpack, weiche Arme, etwas Bauch.

## Starten

Voraussetzung: Node.js ≥ 20.19 (getestet mit 22).

```sh
npm install          # .npmrc setzt legacy-peer-deps
npm run dev          # http://localhost:5173 (auch im WLAN erreichbar, aber ohne HTTPS)
npm run build        # Typprüfung + Produktions-Build nach dist/
npm run preview      # dist/ lokal ausliefern
npm test             # Engine-Tests (Vitest)
```

Rauchtest im echten Browser (Chromium mit iPhone-Maßen, Playwright muss installiert sein):

```sh
node e2e/rauchtest.cjs http://localhost:4173/ test-results
```

Er geht Onboarding → Bizepscurls links → Satz → sichtbare Änderung → Reload durch und prüft,
dass XP und Sätze erhalten bleiben und keine Konsolenfehler auftreten. Die Bilder landen in `test-results/`.

## Auf dem iPhone testen (HTTPS)

Safari braucht HTTPS für Service Worker und »Zum Home-Bildschirm« als App. Zwei fertige Wege:

- **GitHub Pages:** Einmalig *Settings → Pages → Source: GitHub Actions* wählen. Jeder Push auf `main`
  läuft durch `.github/workflows/pages.yml` (Tests, Build, Veröffentlichung).
- **Netlify:** Repository verbinden; `netlify.toml` setzt Build-Befehl, `dist/` und die Cache-Header.

Bei jeder Änderung `APP_VERSION` in `index.html` hochzählen. Die App prüft beim Öffnen und beim Zurückholen
in den Vordergrund, ob eine neue Fassung da ist; ein Tipp auf die gepunktete Versionsnummer unter
*Einstellungen → Über* prüft von Hand. Nach einem Update erscheint einmal »Version X ist geladen«.

## Was die App kann

| Bereich | Inhalt |
|---|---|
| Avatar | MakeHuman-Körper (Mann 1,79 m, Frau 1,66 m), Haut in drei Tönen, Haare, Augen, Brauen, Wimpern; Shorts bzw. Shorts + Bustier per Shader; lockere Haltung über ein vereinfachtes MakeHuman-Skelett (Linear Blend Skinning nach der Muskelverformung) |
| Verformung | je Muskel und Seite eigene Maske; Mischung aus 3 × 3 Muskel-/Fett-Formen; Pump als kurzzeitiger Zuschlag; Muskelzuwachs und Fettabbau getrennt gerechnet (Form = D(μ, ω₀) + D(μ₀, ω) − D(μ₀, ω₀)), sonst zieht MakeHumans Gewichtsachse die Muskeln beim Abnehmen mit herunter; V-Form: Lat, Schultern, Brust und Trapez machen den Brustkorb breiter und rücken die Arme mit der Schulter nach außen, die Taille bleibt; Oberschenkel und Waden wachsen um ihre Achse (Knie, Knöchel und Hüfte fest), das Gesäß wölbt sich nach hinten |
| Training | Pläne (Ganzkörper, Push, Pull, Legs, …), 43 Übungen mit Muskelkoeffizienten, Seite (beide/links/rechts), Gewicht, Wiederholungen, RIR, Schmerz-Markierung |
| Muskelatlas | Tabs Vorne/Hinten/Seite, Gruppenleiste (Brust bis Waden), Darstellungen *Haut*, *Entwicklung* (Farbskala), *Anatomie* (Muskelmodell mit echten Muskelformen aus BodyParts3D, Fasern, Sehnen und Knochen; unabhängig vom Körperfett); Muskel antippen → Funktion primär/sekundär, Entwicklungsstand links/rechts, beteiligte Übungen |
| Evolution | Vorher/Nachher-Vergleich, Rang (Lauch → Adonis → Beast), Archetypen mit Hysterese, Verläufe je Muskel; **Vorschau**: Plan (Ganzkörper, Push/Pull/Legs, Ober-/Unterkörper) 2–5× pro Woche über 12–52 Wochen durch die Engine spielen und den Körper Woche für Woche mitwachsen lassen – ab dem echten Stand, ohne zu speichern. Körperfett ist dabei eine eingestellte Annahme (bleibt / weniger / definiert), kein Modell; »definiert« geht nur bis zur athletischen Form (MakeHuman-Gewicht 0,5), weil die Gewichtsachse darunter den ganzen Körperbau samt Muskeln verkleinert |
| Coach ATLAS | regelbasiert, vier Stile (Kumpel, Drill, Wissenschaftler, Game-Master); stellt keine Diagnosen |
| Daten | IndexedDB (Dexie), Rückfall auf localStorage; Export/Import als JSON; alles bleibt auf dem Gerät |
| Sonstiges | reduzierte Bewegung, 2D-Ersatz ohne WebGL, Diagnose-Ansicht, Zeitreise-Testmodus für Abbau und Gedächtnis |

## Das Modell in Kürze

Der Zustand wird bei jedem Start **deterministisch aus den gespeicherten Sätzen** nachgerechnet; doppelte
Satz-IDs zählen nur einmal, XP-Ereignisse haben eindeutige Schlüssel.

- **Reiz je Einheit:** Dosis = Koeffizient × Satzqualität (Wiederholungen, RIR). Innerhalb einer Einheit sättigt
  er als `S = 1 − e^(−D/4)`, über die Woche zusätzlich mit `e^(−Last/18)`. Unbegrenzt viele Sätze bringen
  daher nicht unbegrenzt Zuwachs.
- **Wachstum:** `Δ = r · ΔS · Wochenfaktor · (1 − Entwicklung/aMax)² · Gedächtnis`. Gedächtnis =
  `1 + κ · (Höchststand − aktuell)/Höchststand`.
- **Abbau:** zuerst eine Schonfrist, dann eine weiche Rampe und danach exponentieller Abbau mit Halbwertszeit.
  Der Höchststand bleibt als Grundlage für das Muskelgedächtnis erhalten.
- **Pump:** sättigend, Halbwertszeit 25 Minuten, ändert die Entwicklung nicht.

| Regel | Arcade | Realismus |
|---|---|---|
| Wachstumsrate r je Einheit | 0,05 | 0,008 |
| Schonfrist | 10 Tage | 21 Tage |
| Halbwertszeit Abbau | 35 Tage | 84 Tage |
| Gedächtnis κ | 3 | 2 |

Diese Zahlen sind **Spielannahmen**, keine physiologischen Messwerte. Arcade ist auf sichtbaren Fortschritt in
Wochen ausgelegt, Realismus auf Monate.

## Aufbau

```
src/engine/    Muskeln, Übungen, Modell (Wachstum/Abbau/Pump), XP, Archetypen, Coach – ohne UI, getestet
src/avatar/    Körperdaten laden, Muskelmasken, Verformung, Shader, 3D-Bühne
src/store/     Zustand (Zustand-Store), Speicher (Dexie), Profil, Diagnose
src/ui/        Seiten und Bausteine; eine einzige WebGL-Leinwand wandert zwischen den Seiten
src/labor/     Entwicklungsansicht: index.html#labor?modus=haut&g=w&einzel=bizeps&seite=L&wert=1
tools/         Asset-Pipeline (MakeHuman → public/modelle)
public/        Service Worker, Manifest, Icons, erzeugte Modelle und Texturen
tests/         Engine-Tests (Vitest)
e2e/           Rauchtest mit Playwright
```

## Assets neu erzeugen

Die Dateien in `public/modelle/` sind bereits erzeugt und eingecheckt. Neu bauen nur bei Änderungen an der
Pipeline:

```sh
MH_DATA=/pfad/makehuman/data MH_SYSTEM=/pfad/makehuman-system-assets npm run assets
```

`MH_DATA` ist der `data`-Ordner aus dem MakeHuman-Repository (Basisnetz `hm08`, Targets, Hilfsgruppen,
`rigs/default.mhskel` und `rigs/default_weights.mhw` für die Haltung),
`MH_SYSTEM` das System-Asset-Paket (Haut, Haare, Augen, Brauen, Wimpern).

### Muskelmodell (echte Muskelformen)

*Anatomie* und *Entwicklung* zeigen echte Muskeln als eigene 3D-Körper: `public/modelle/muskeln-{m,w}.bin` (linke Hälfte,
rechts wird beim Laden gespiegelt). Quelle der Formen ist BodyParts3D 4.0. Neu backen:

```sh
# https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_BP3D_4.0_obj_99.zip in einen Ordner entpacken (136 MB)
npm run muskeln -- <ordner> m & npm run muskeln -- <ordner> w & wait    # etwa 90 s; ENTWURF=1 rechnet gröber
npm run haut                                                            # danach: Hautform, etwa 20 s, braucht nur die .bin-Dateien
```

1. **Zuordnen** (`tools/muskel-daten.ts`): 150 Teile (93 Muskelteile, 3 Sehnen, 54 Knochen und Knorpel) → Muskeleinheiten der App, Sehnenanteile, Ursprung und Ansatz.
2. **Ergänzen** (`tools/muskel-kern.ts`): Latissimus und gerader Bauchmuskel fehlen in der Quelle. Der Latissimus entsteht als
   gespannte Fasern von Dornfortsätzen und Beckenkamm zum Oberarm über der Rumpfhülle, der gerade Bauchmuskel durch
   Teilung an der Linea semilunaris samt Schaltsehnen. Dazu Kniekappe (Quadrizepssehne, Kniescheibenband) und Tractus als Band.
3. **Einpassen**: grob über Querschnitte je Körperabschnitt, dann fein über den Abstand Haut → Muskelhülle, stark geglättet.
   Danach Schichtung (Rückenstrecker unter die Lendenfaszie usw.).
4. **Fertigstellen**: in keinem Wachstumszustand sichtbare Dreiecke weglassen, Faserrichtung (harmonisches Feld Ursprung →
   Ansatz), Querlage zur Faser (kleinste Quadrate; bei Fächern konjugiert harmonisch, also ohne Wellen), Sehnen, Verschattung.

Zur Laufzeit (`src/avatar/muskelnetz.ts`) folgt jeder Muskelpunkt vier Punkten der Körperoberfläche; zusätzlich wächst jeder
Muskel proportional zu seiner Dicke; bringt die Körperform schon genug mit, kommt nichts dazu (`berechneZuschlag`), beim
Untrainierten ist das Schrumpfen auf 2 mm begrenzt. Flache Muskeln (Brust, Schultern, Nacken, Latissimus, Gesäß, Bauch) sind in
der Vorlage nur wenige Millimeter dick und bekämen so kaum Volumen; sie wachsen mit einem Faktor je Muskel (`wuchsFaktor`,
Brust beim Mann 3,4-fach). Oberarm und Hals haben eigene Wachstumsfelder (`morph.ts`, `wachstum.ts`). Körperfett bleibt in dieser Ansicht außen vor. Lädt das Modell nicht, springt die gemalte
Anatomie ein (Labor: `&modell=alt`).

**Hautansicht** (`src/avatar/hautnetz.ts`, `tools/haut-kern.ts`): Das Körpernetz hat an Rumpf und Gliedern Kanten von 2 bis
5 cm. Beim Laden wird es dort auf rund 1 cm verfeinert (85.700 Dreiecke beim Mann) und die Haut über die Muskeln gespannt.
Der Bäcker misst beim trainierten Körper (μ = 1,25) von jedem Hautpunkt aus den Abstand zur Muskeloberfläche, überspannt
schmale Furchen, glättet und legt 2,5 mm Haut darüber. Ergebnis: `hautform-{m,w}.bin` (Versatz und Verschattung je Punkt)
und `relief-{m,w}.png` (Feinheiten unter ~1 cm). Die App blendet beides mit wachsendem Muskel ein und mit Körperfett aus.
Die Brust wird dabei als gewölbte Platte geformt: Umriss vom Muskel, Unterkante beim Mann 2,8 cm unter der Brustwarze (die
Muskelvorlage endet 1 cm darüber), Rinne am Brustbein. Am Arm kommt eine runde Schulterkappe dazu, und die Einschnürung zwischen Schulter und Bizeps/Trizeps wird
aufgefüllt (obere konvexe Hülle des Halbmessers je Winkelsektor). Maßstab sind gemeinfreie Fotos trainierter Männer (Wellcome
Collection; Otto Arco, *How to Learn Muscle Control*, 1925) und die Körpermaße der Studie ANSUR II. Der Rücken bekommt eine schmale
Rinne über der Wirbelsäule zwischen den Säulen der Rückenstrecker und eine Taille ohne Absatz. Am Übergang vom
Rücken in den Arm (hintere Achselfalte) rückt die Haut zusätzlich frei verschoben auf eine Schräge (`nr`/`weg` in `hautform-*.bin`). Gebacken wird für den Körper, den die
App zeigt: mittlere Körperform, bis »definiert« abgenommen. Lücken zwischen den Muskelmasken übernehmen den Wert der Nachbarn
(`muskelFeld` in `morph.ts`), sonst schnürt sich der Körper dort ein. Fehlen die Dateien, bleibt die einfache Körperform.

### Anatomie-Texturpaket (Ersatz)

Die gemalte Anatomie nutzt je Geschlecht drei Texturen in `public/modelle/` (`anatomie-{m,w}-farbe.jpg`,
`-hoehe.png`, `-karte.png`). Sie werden ohne Grafikprogramm aus dem Körpernetz und den Muskelmasken gebacken:

```sh
npm run anatomie     # tools/anatomie-backen.mjs, etwa 30 s je Geschlecht, braucht python3 mit Pillow
```

`tools/anatomie-kern.ts` wertet je Texel die Masken aus und schneidet die sichtbaren Muskeln nach ihrer echten Form zu
(Brust, Trapez, Lat, Beckenkamm, Leistenband, Gesäß, Deltamuskel, Wade …). An der seitlichen Brustwand verzahnen sich
fünf Finger des Sägemuskels mit den Ursprungszacken des äußeren schrägen Bauchmuskels entlang einer schrägen Linie vom
Unterrand des Brustmuskels zum Latissimus; die Fasern beider folgen ihrer echten Richtung. Am Rücken läuft der Trapez als
Drachen vom 12. Brustwirbel zur Wurzel der Schulterblattgräte und an ihr entlang zur Schulterhöhe; darunter liegen
Untergrätenmuskel und großer Rundmuskel frei (Oberrand des Lat über den unteren Schulterblattwinkel zur Achsel), im Dreieck
am Schulterblattrand der Rautenmuskel. Die Trizepssehne läuft in den freien Ellbogenhöcker, der Bizeps spitz in eine schmale
Endsehne, die Aponeurose des äußeren schrägen Bauchmuskels beginnt an der Linie vom Rippenbogen zum Darmbeinstachel.
Ein Saum von 1,5 Texeln um jede UV-Insel wird mit der über die Kante fortgesetzten Lage gebacken, und die Strangbreite
richtet sich nach dem Phasengefälle im Raum: so laufen Fasern und Furchen ohne Linie über UV-Nähte. Die Karte trägt je Texel die Einheit;
zur Laufzeit färbt die App darüber Entwicklung und Auswahl, und ein Tipp trifft den Muskel texelgenau.
Muskelgrenzen sind Furchen im Relief statt gezeichneter Linien; helle Faszie gibt es nur an Linea alba, Mittellinien und den
Sehnenzügen des Sixpacks. Fasern sind gezeichnete Stränge mit eigener Helligkeit (in der Farbe, nicht im Relief, damit sie
nicht glitzern; wo die Textur zu grob ist, doppelt so breit), Sehnenübergänge fiedern aus. Die Reliefkarte trägt im
Grünkanal die Furchentiefe, damit Furchen kein Glanzlicht fangen.
An den Gliedmaßen folgt der Faserverlauf dem Muskelbau: Spindel (Bizeps, Unterarm, Beinbeuger), Fächer zum Ansatz
(Deltamuskel), gefiedert (gerader Quadrizeps mit Mittelsehne, seitlicher und innerer Quadrizeps, Wade). Muskelgewebe bekommt im
Shader einen feuchten Glanz, Sehnen bleiben seidenmatt.

### Licht, Schatten und Umgebungsverdeckung

Das Hauptlicht wirft weiche Schatten (PCF-Schattenkarte, 2048², Vogel-Abtastung): Arme auf die Rumpfseiten, Kinn auf den
Hals, die Figur auf den Boden. Dazu kommt eine je Körperpunkt vorab berechnete Umgebungsverdeckung
(`public/modelle/ao-{m,w}.bin`, 1 Byte je Punkt): Achseln, Schritt, Kniekehlen und Armunterseiten bekommen weniger Umgebungslicht. Neu berechnen:

```sh
npm run ao           # tools/ao-backen.mjs, etwa 15 s je Geschlecht (96 Strahlen je Punkt, 25 cm Reichweite)
```

Im Labor lassen sich beide zum Vergleich abschalten: `#labor?...&ao=0&schatten=0`.

## Lizenz der Körpermodelle

Muskel- und Knochenformen: **BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International**
([Lizenz](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html)). Geändert: vereinfacht, an unsere Körper angepasst,
verdeckte Teile entfernt, Latissimus, gerader Bauchmuskel und Kniekappe ergänzt.

Basisnetz, Targets, Skelett mit Gewichten, Proxies und System-Assets stammen von [MakeHuman](https://static.makehumancommunity.org/makehuman/faq/are_makehuman_files_free.html)
und stehen unter **CC0**. Die Software-Werkzeuge von MakeHuman (AGPL) werden nicht verwendet; die Pipeline in
`tools/` ist eigenständig.
