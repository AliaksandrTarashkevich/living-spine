# v4: что сгенерировать (для Алекса)

Схема по рецепту kiosa: **пластина из генеративной модели → наша посчитанная физика и HUD поверх → рендер через Playwright и ffmpeg.**
От тебя нужны только пластины (картинки) и, по желанию, короткие клипы. Всё остальное собирает сессия v4.

Куда класть (папка в git не попадает):
- картинки: `v4-prompt-pack/assets/plates/plate_01.png`, `plate_02.png`, …
- клипы: `v4-prompt-pack/assets/clips/clip_01.mp4`, `clip_02.mp4`, …

Нумеруй по порядку генерации и не перезаписывай. Неудачные варианты тоже пригодятся для видео.

---

## 1. Главная пластина (обязательно)

**Почему требования именно такие.** Физика рассчитана на геометрию в миллиметрах: передняя сторона слева, задняя справа, позвоночник стоит вертикально. Чтобы оверлей лёг точно на картинку, анатомия должна совпадать по ориентации и составу.

| Параметр | Требование |
|---|---|
| Формат | 4:5, портрет |
| Разрешение | максимум, что даёт модель, минимум 2048×2560, идеально 4K (3456×4320). Наезды делаются кропом ×3, поэтому мелкие детали важны |
| Вид | строго боковой (сагиттальный) срез по середине, камера перпендикулярна срезу, без перспективы и наклона |
| Ориентация | **перед (живот) слева, спина справа, голова сверху**. Позвоночник почти вертикальный, лёгкий лордоз допустим |
| Состав | полностью видны тела **L3, L4, L5** и диски **L3–L4, L4–L5**, сверху и снизу обрезаны края соседних дисков. Позвоночный канал с конским хвостом (cauda equina) в спинномозговой жидкости, твёрдая оболочка (дура), остистые отростки, жёлтая связка, красная мышца спины (erector spinae), жир под кожей |
| Патология | **задняя грыжа диска L4–L5**, умеренная: сужает канал примерно наполовину (это сцена «stenosis jet») |
| Фон | чисто чёрный |
| Свет | ровный, мягкий, мокрый глянец, **без размытия глубины резкости** на срезе (иначе кропы будут мыльные) |
| Нельзя | текст, подписи, стрелки, водяные знаки, линейки, рамки, рентген или МРТ-стилистика, мультяшность, несколько срезов на одной картинке |

**Промпт (EN):**

```
Photoreal 4K anatomical specimen photograph, true midsagittal section of a human lumbar spine, L3 to L5, viewed exactly side-on, orthographic, camera perpendicular to the cut surface. Anterior (belly side) on the LEFT, posterior (back) on the RIGHT, head at the top, spine nearly vertical with a slight lordosis. Three complete vertebral bodies L3, L4, L5 with wet porous red trabecular bone and thin ivory cortical rims; two intervertebral discs L3-L4 and L4-L5 with white glistening annulus fibrosus rings and a translucent gel-like nucleus pulposus; edges of the adjacent discs cut off at top and bottom frame. A moderate posterior disc herniation at L4-L5 narrowing the spinal canal by about half. Spinal canal with clear cerebrospinal fluid, thin dura mater, and the cauda equina as fine ivory nerve fibres running vertically. Ligamentum flavum in yellow between the laminae, spinous processes with cancellous bone, dark red erector spinae muscle with visible fibre direction behind them, yellow subcutaneous fat at the far right. Wet glossy surfaces, soft even studio lighting, everything in sharp focus edge to edge, no depth of field blur, macro detail. Pure black background. Portrait 4:5. No text, no labels, no arrows, no watermark, no scale bar.
```

**Negative (если модель поддерживает):** `text, labels, letters, watermark, arrows, ruler, frame, MRI, x-ray, CT, illustration, cartoon, 3D render look, blur, depth of field, bokeh, multiple slices, perspective, tilted, mirrored, anterior on the right`

Сделай **3–4 варианта** и положи все. Сессия выберет тот, где анатомия ближе к реальным пропорциям: тело позвонка примерно 34 мм в глубину и 26–27 мм в высоту, диск 9–11 мм.

**Что проверить глазами до отправки:** перед слева; три целых позвонка; грыжа сзади на нижнем диске; в канале видны нервные волокна; нет текста.

---

## 2. Крупные пластины (по желанию, но заметно поднимают качество)

Кроп ×3 даже с 4K теряет детали. Если модель умеет делать картинку по референсу (image-to-image / reference), сгенерируй крупные планы **с главной пластиной как референсом**, чтобы совпадали цвет и фактура. Формат тот же 4:5, тот же свет, чёрный фон, без текста.

| Файл | Что в кадре |
|---|---|
| `plate_disc.png` | диск L4–L5 крупно: кольца фиброзного кольца, полупрозрачное ядро, хрящевые замыкательные пластинки сверху и снизу, под ними губчатая кость с капиллярами |
| `plate_marrow.png` | задняя половина тела L4 крупно: губчатая кость с красным костным мозгом, базивертебральная вена выходит через отверстие в задней стенке в эпидуральное венозное сплетение |
| `plate_canal.png` | канал на уровне грыжи: дура, CSF, нервные корешки, грыжа давит спереди |
| `plate_muscle.png` | остистый отросток, межостистая связка, erector spinae с волокнами, подкожный жир |

Промпт: возьми главный и замени первую фразу на `Extreme macro close-up of …` с описанием из таблицы. Остальное оставь как есть: ориентация, свет, чёрный фон, без текста.

---

## 3. Клипы (по желанию)

Клипы дают «живую» фактуру: блики, микродрожание жидкости. **Всё важное движение (CSF, кровь, диффузия) мы рисуем сами из посчитанной физики**, поэтому без клипов тоже будет работать. Если делаешь, то так:

| Параметр | Требование |
|---|---|
| Тип | image-to-video **из главной пластины** (или из крупной) |
| Длина | 4–6 с, сессия возьмёт самые чистые 2–4 с |
| Разрешение и формат | как у пластины, 4:5, максимально доступное |
| Камера | **зафиксирована**: без наезда, панорамы, зума, тряски |
| Движение | только микродвижение: лёгкий пульс жидкости в канале, мерцание мокрых бликов, едва заметное «дыхание» мышцы |
| Нельзя | кость двигается или «кипит», волокна ползут по диску, грыжа растёт, морфинг, появляется текст |

**Промпт (EN):**

```
Locked-off static camera, no camera movement, no zoom. The anatomical specimen stays perfectly still: bone and discs never move or deform, the herniation stays unchanged. Only subtle living micro-motion: a faint rhythmic pulse of the clear fluid in the spinal canal about once per second, gentle shimmer of wet highlights, very slight breathing of the red muscle fibres. Realistic, no morphing, no text.
```

Сделай **3–5 дублей**. Сессия замерит движение в каждом через optical flow и выкинет дубли, где кость «кипит».

---

## Когда готово

Просто напиши в сессии v4, что файлы лежат. Можно частями: сначала одну главную пластину, она уже разблокирует сборку.
