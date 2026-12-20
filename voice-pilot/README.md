<!-- Nikita Visual Arts – nikitavisual.art -->
<p align="center">
  <img src="../assets/brand/logo-horizontal.png" alt="Nikita Visual Arts" width="280"><br>
  <strong>Nikita Visual Arts – nikitavisual.art</strong>
</p>

<div dir="rtl">

# פיילוט שליטה קולית בעברית למשרד – Q-SYS + Home Assistant

החבילה מאפשרת לשלוט במשרד בקול, בעברית: להפעיל מצבים (ישיבה, מצגת, שיחת וידאו, כיבוי), לשנות ווליום ולהשתיק. הדיבור מתומלל בענן (Home Assistant Cloud). הפקודות מזוהות בתוך Home Assistant, ו־Home Assistant שולח אותן ל־Q-SYS Core דרך QRC.

```
 דיבור ──► Voice PE (מיקרופון בחדר)
              │ Wi-Fi
              ▼
        Home Assistant ──► Home Assistant Cloud (תמלול עברית)
              │ QRC, TCP 1710
              ▼
        Q-SYS Core ──► בלוק Voice Bridge ──► סנאפשוטים, Gain, מקרן...
```

## מה בחבילה

| קובץ | מה הוא עושה | לאן מעתיקים |
|---|---|---|
| `plugins/NikitaVoiceBridge.qplug` | פלאגין Q-SYS: מצבים, ווליום, השתקה ומתג "קול פעיל" לכל חדר | תיקיית הפלאגינים של Q-SYS Designer |
| `homeassistant/custom_sentences/he/qsys_voice.yaml` | כל משפטי הפקודה בעברית (זכר ונקבה) | `config/custom_sentences/he/` |
| `homeassistant/packages/qsys_voice.yaml` | מה כל פקודה עושה, ומה העוזר עונה | `config/packages/` |
| `homeassistant/custom_templates/qsys_voice.jinja` | שמות החדרים והמצבים בעברית לתשובות | `config/custom_templates/` |
| `homeassistant/qsys_qrc.yaml` | הישויות של Q-SYS ב־Home Assistant | `config/` |
| `homeassistant/configuration_snippet.yaml` | השורות להוסיף ל־`configuration.yaml` | מעתיקים את התוכן |

## 1. מה צריך לקנות

לא בדקתי מחירים או זמינות בארץ.

| פריט | כמות | הערות |
|---|---|---|
| **Home Assistant Green**, או מיני PC עם Intel N100/N150 (8–16GB RAM, SSD) | 1 | השרת. התמלול בענן, אז לא צריך מחשב חזק. Green הוא הכי פשוט להתקנה. גם Raspberry Pi 5 יכול להתאים, אבל לא בדקתי. |
| **Home Assistant Voice Preview Edition** | 1 לכל חדר | מיקרופונים ורמקול קטן מובנים. מתחבר ב־Wi‑Fi ומקבל חשמל מ־USB‑C. **לפני ההזמנה כדאי לבדוק** אם ספק כוח USB‑C כלול בקופסה. |
| **מנוי Home Assistant Cloud** | 1 | התמלול והקול בעברית (he-IL). |
| כבל רשת לשרת | 1 | עדיף שהשרת יהיה באותה רשת כמו ה־Core (LAN A). |
| (לא חובה) כבל 3.5 מ״מ לכניסה של Q-SYS | 1 לכל חדר | כדי שתשובות העוזר יישמעו ברמקולי החדר. ייתכן שיידרש DI או התאמת רמות. לא בדקתי על מכשיר אמיתי. |
| (לא חובה) UPS קטן | 1 | לשרת. |

**רשת:** צריך Wi‑Fi במקום שבו Voice PE עומד. השרת צריך להגיע ל־Core ב־TCP 1710. אם יש VLAN או פיירוול בין השרת ל־Core, צריך לפתוח את הפורט הזה.

## 2. הגדרה ב־Q-SYS Designer

1. מעתיקים את `NikitaVoiceBridge.qplug` לתיקיית הפלאגינים (`Documents\QSC\Q-Sys Designer\Plugins`) ומפעילים את Designer מחדש.
2. גוררים את **Nikita Visual Arts → Voice Bridge** לסכמה.
3. מגדירים את המאפיינים:

| מאפיין | ברירת מחדל | מה זה |
|---|---|---|
| Room Count | 2 | מספר החדרים (עד 12) |
| Room Names | `Meeting Room,Open Space` | שמות החדרים לתצוגה בלבד, מופרדים בפסיקים |
| Scene Names | `Off,Meeting,Presentation,Video Call` | שמות המצבים, 2 עד 8. **הראשון הוא מצב הכיבוי.** אם משנים אותם, צריך לעדכן גם את קבצי Home Assistant. |
| Volume Min / Max (dB) | ‎-40 / 0 | הטווח שהווליום (0–100%) ממופה אליו. ב־0% נשלח ‎-100 dB. |
| Volume Step (%) | 5 | הצעד של כפתורי ‎+ / ‎- בפלאגין. Home Assistant משנה ב־10%. |

4. בחלון ה־Properties של הבלוק: **Code Name = `VoiceBridge`**, **Script Access = External** (או All).
5. חיווט, לכל חדר:
    - `Room N Scene Out K` → כניסת **Load** של הסנאפשוט המתאים (Snapshot Controller), או לכל פעולה אחרת: מקרן, תאורה ועוד.
    - `Room N Gain` → פין ה־Gain של בלוק Gain שמחזיק את ווליום החדר. הטווח של הפין הוא ‎-100 עד ‎+20 dB, כמו בבלוק Gain רגיל.
    - `Room N Mute` → פין ה־Mute של אותו בלוק Gain.
    - לא חובה: `Room N Active K` (נורית למצב פעיל), `Room N Voice Enabled`, ו־`All Off`.
6. **QRC:** ה־Core מאזין ל־QRC בפורט 1710. אם **Access Control** מופעל ב־Core, צריך ליצור משתמש ל־Home Assistant. את שם המשתמש והסיסמה מזינים באינטגרציה.
7. מעלים את התכנון ל־Core.

**מתג VOICE בכל חדר:** כשהוא כבוי, Home Assistant לא מבצע פקודות קוליות בחדר הזה (למשל בישיבה רגישה) ועונה "השליטה הקולית כבויה". כדאי לשים אותו גם על מסך המגע.

## 3. הגדרת Home Assistant

1. **התקנה:** מתקינים Home Assistant OS על השרת (ב־Green הוא כבר מותקן) ומשלימים את ההגדרה הראשונית.
2. **Home Assistant Cloud:** Settings → Home Assistant Cloud. מתחברים עם המנוי.
3. **HACS ואינטגרציית QRC:**
    - מתקינים HACS.
    - ב־HACS מוסיפים Custom repository: `https://github.com/nkvoll/home-assistant-qsys-qrc`, בקטגוריה Integration. מורידים ומפעילים מחדש.
    - Settings → Devices & services → Add integration → **Q-Sys QRC Integration**. מזינים:
        - **Core name: `office_core`**. אם בוחרים שם אחר, צריך לשנות אותו גם ב־`qsys_qrc.yaml`.
        - כתובת ה־IP של ה־Core, פורט 1710, ושם משתמש וסיסמה אם יש.
4. **מעתיקים את קבצי `homeassistant/`** לתיקיית `config`, לפי הטבלה למעלה. אפשר דרך התוסף File editor או Samba.
5. מוסיפים ל־`configuration.yaml` את התוכן של `configuration_snippet.yaml`.
6. Developer tools → YAML → **Check configuration**, ואז מפעילים מחדש.
7. בודקים שיש ישויות כמו `text.qsys_room_1_scene`, `number.qsys_room_1_volume` ו־`switch.qsys_room_1_mute`. אם השמות יצאו אחרת, צריך לעדכן אותם ב־`packages/qsys_voice.yaml`.
8. **העוזר הקולי:** Settings → Voice assistants → Add assistant:
    - Language: **עברית**
    - Conversation agent: **Home Assistant**
    - Speech-to-text: **Home Assistant Cloud**, עברית
    - Text-to-speech: **Home Assistant Cloud**, קול עברי
9. **Voice PE:** מחברים לחשמל ומגדירים דרך אפליקציית Home Assistant בטלפון (Wi‑Fi). משייכים לאזור (Area) ולעוזר העברי. מילת ההפעלה באנגלית, למשל **"Okay Nabu"**. מילת הפעלה בעברית לא נתמכת היום.
10. **חדר ברירת המחדל:** פקודה בלי שם חדר ("מצב ישיבה") הולכת לחדר שמוגדר ב־`input_number.qsys_voice_default_room` (ברירת מחדל: 1).

## 4. מה אפשר להגיד

אחרי מילת ההפעלה:

| פקודה | דוגמאות |
|---|---|
| מצב | "הפעל מצב ישיבה בחדר הישיבות", "תעבור למצב מצגת", "מצב זום", "שימי מצב פגישה באופן ספייס" |
| כיבוי חדר | "כבה את חדר הישיבות", "תכבי את המערכת", "כבה את המקרן בחדר ישיבות" |
| כיבוי הכול | "כבה את כל המשרד", "תכבי הכל" |
| ווליום | "תגביר את הווליום", "יותר שקט", "תנמיכי את הקול במשרד הפתוח" |
| ווליום מדויק | "שים את הווליום על 40 אחוז", "ווליום חמישים בחדר ישיבות" |
| השתקה | "תשתיק את החדר", "השתק בחדר הישיבות", "בטל השתקה", "תחזירי את הקול" |

שמות החדרים שמוגדרים כרגע: **חדר ישיבות / חדר הישיבות** (חדר 1), **אופן ספייס / המשרד הפתוח / החלל הפתוח** (חדר 2). המצבים: **כבוי, ישיבה/פגישה, מצגת/הרצאה, שיחת וידאו/זום/טימס**.

### שינוי חדרים ומצבים

- **שם חדר חדש או נוסף:** מעדכנים בשלושה מקומות:
    - ברשימה `qsys_room` שבקובץ `custom_sentences/he/qsys_voice.yaml`.
    - במאקרו `room_name` / `room_in` / `all_rooms` שבקובץ `custom_templates/qsys_voice.jinja`.
    - ב־`qsys_qrc.yaml`: מעתיקים בלוק של חדר ומחליפים את המספר.
- **מצב חדש:** מוסיפים אותו ל־Scene Names בפלאגין. אחר כך מוסיפים אותו לרשימה `qsys_scene` (ה־`out` חייב להיות זהה לשם בפלאגין) ולמאקרו `scene_name`.
- אחרי כל שינוי: Developer tools → YAML → **Reload conversation**, או הפעלה מחדש.

## 5. איך בודקים את הפיילוט

1. Settings → Voice assistants → העוזר העברי → ⋮ → **Debug**. כאן רואים מה תומלל, איזו פקודה זוהתה ומה נשלח.
2. מתחילים בהקלדה (Assist בממשק) ורק אחר כך עוברים לדיבור. כך מפרידים בין בעיות תמלול לבעיות זיהוי פקודה.
3. מבחן מומלץ: 3–4 אנשים, כל אחד 20 פקודות, עם מזגן דולק ובמרחקים שונים מה־Voice PE. רושמים אחוז הצלחה ואילו מילים תומללו לא נכון.
4. כשמילה מתומללת בקביעות לא נכון (למשל "זום" יוצא "זוּם."), מוסיפים את הגרסה השגויה לרשימה בקובץ המשפטים.

## 6. מה נבדק ומה לא

**נבדק:**

- **הפלאגין:** בדיקת תחביר Lua, ובדיקה על סימולציה של סביבת Q-SYS. נבדקו כל הפונקציות של זמן התכנון (1, 2 ו־12 חדרים), החלפת מצבים, שחזור מצב אחרי הפעלה מחדש בלי להפעיל טריגרים, מיפוי ווליום ל־dB, ו־All Off.
- **משפטי העברית:** 27 משפטים נבדקו מול מנוע זיהוי הפקודות של Home Assistant (hassil 3.13.1). כולם זוהו נכון, כולל מספרים במילים ("חמישים"), "50%" ונקודות ופסיקים שהתמלול מוסיף. משפט לא קשור ("תזמין פיצה") לא זוהה.
- **התבניות:** הרצתי את התבניות של `qsys_voice.yaml` ב־Jinja עם מצב מדומה של Home Assistant. נבדקו חדר ברירת מחדל, גבולות הווליום, מתג VOICE כבוי ו־All Off.

**לא נבדק:**

- **החומרה:** לא נטען ב־Q-SYS Designer ולא רץ על Core אמיתי. לא חובר ל־Home Assistant אמיתי, ל־Voice PE או ל־Home Assistant Cloud.
- **התחברות האינטגרציה:** לא בדקתי ש־`qsys_qrc.yaml` עובר את בדיקת האינטגרציה עצמה. השוויתי את המפתחות לקוד שלה, אבל לא הרצתי אותה.
- **ה־ComboBox:** תיבת המצבים מקבלת את רשימת השמות בזמן ריצה. לא בדקתי שזה עובד בכל גרסה של Q-SYS.
- **כתיבת שם המצב:** האינטגרציה שולחת את שם המצב כ־`Value` מסוג טקסט. לא בדקתי ש־Core מקבל את זה לבקרת טקסט. אם לא, צריך לשנות לשליחת `String`.
- **דיוק ומהירות:** לא בדקתי את דיוק התמלול בעברית בחדר אמיתי, ולא את זמן התגובה.
- **שמות הישויות:** לא בדקתי שהם יוצאים בדיוק כמו בקובץ, למשל `text.qsys_room_1_scene`.

</div>

---

<p align="center">
  <img src="../assets/brand/logo-icon.png" alt="Nikita Visual Arts" width="48"><br>
  Nikita Visual Arts – nikitavisual.art
</p>
