# Serialize Multiset Codec

Компактная сериализация мультимножества целых чисел из диапазона `1..300` в ASCII-строку.

## Что делает

- Принимает массив чисел длиной от `5` до `1000`
- Сериализует в короткую строку (`serialize`)
- Восстанавливает исходное мультимножество (`deserialize`)
- Считает коэффициент сжатия относительно CSV (`compressionRatio`)

Кодек выбирает самый короткий из 3 форматов:

- `M1:` + Base64 (LIST)
- `M1:` + Base64 (FREQ)
- `S1:` + Base91 (SHORT)

## Установка

```bash
npm install
```

## Запуск тестов

```bash
npm test
```

## Использование

```js
import {
  naiveSerialize,
  serialize,
  deserialize,
  compressionRatio,
} from "./multiset_codec.js";

const nums = [1, 300, 237, 188, 188];
const naive = naiveSerialize(nums);
const compact = serialize(nums);
const decoded = deserialize(compact);
const ratio = compressionRatio(naive, compact);

console.log({ naive, compact, decoded, ratio });
```

## Файлы проекта

- `multiset_codec.js` — реализация кодека
- `multiset_codec.test.js` — Jest-тесты
- `jest.config.cjs` — конфигурация Jest
