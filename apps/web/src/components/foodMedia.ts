/**
 * Привязка изображений ресторанов и блюд к локальным файлам в `public/food/`.
 *
 * Как только пользователь положит сгенерированные картинки в
 *   apps/web/public/food/restaurants/<slug>.png
 *   apps/web/public/food/dishes/<slug>.png
 * они подхватятся автоматически без правки кода и базы.
 * Пока файлов нет, рестораны показывают тематическую запасную обложку,
 * а блюда — аккуратную иконку.
 */

export interface RestaurantMedia {
  slug: string;
  primary: string;
  fallback: string;
}

const RESTAURANT_RULES: Array<{ match: RegExp; slug: string; fallback: string }> = [
  // 7 сетей общепита с доставкой везде — индивидуальные обложки
  { match: /вкусно\s*[—–-]\s*и\s*точка/i, slug: "vkusno", fallback: "/food/burger.webp" },
  { match: /бургер\s*кинг/i, slug: "burger-king", fallback: "/food/burger.webp" },
  { match: /rostic/i, slug: "rostics", fallback: "/food/burger.webp" },
  { match: /додо\s*пицца/i, slug: "dodo", fallback: "/food/pizza.webp" },
  { match: /теремок/i, slug: "teremok", fallback: "/food/cover.webp" },
  { match: /крошка\s*картошка/i, slug: "kroshka", fallback: "/food/cover.webp" },
  { match: /шоколадниц/i, slug: "shokoladnitsa", fallback: "/food/cover.webp" },

  // Локальные рестораны Москвы по кухням
  {
    match: /сыроварня|маэстрелло|osteria|пицца|zotman/i,
    slug: "italian",
    fallback: "/food/pizza.webp",
  },
  {
    match: /тануки|якитория|свои люди|нияма|сахалин/i,
    slug: "japanese",
    fallback: "/food/nigiri.webp",
  },
  {
    match: /хачапури|хинкальн|швили|хинкалыч/i,
    slug: "georgian",
    fallback: "/food/cover.webp",
  },
  {
    match: /фарш|bb&burgers|мясо&рыба/i,
    slug: "craft-burgers",
    fallback: "/food/burger.webp",
  },
  {
    match: /пушкин|вареничн|одесса-мама|му-му/i,
    slug: "russian",
    fallback: "/food/cover.webp",
  },
  {
    match: /чихо|фобо|chicko/i,
    slug: "asian",
    fallback: "/food/rolls.webp",
  },
  {
    match: /кофеман|брусник|андерсон|хлеб насущн/i,
    slug: "cafe-bakery",
    fallback: "/food/cover.webp",
  },
  {
    match: /white rabbit|техникум|депо/i,
    slug: "gastro",
    fallback: "/food/cover.webp",
  },
  {
    match: /чайхон|урюк/i,
    slug: "eastern",
    fallback: "/food/cover.webp",
  },
];

export function restaurantMediaFor(name: string): RestaurantMedia {
  const found = RESTAURANT_RULES.find((rule) => rule.match.test(name));
  const slug = found?.slug ?? "gastro";
  const fallback = found?.fallback ?? "/food/cover.webp";
  return {
    slug,
    primary: `/food/restaurants/${slug}.png`,
    fallback,
  };
}

const DISH_RULES: Array<{ match: RegExp; slug: string }> = [
  // Напитки и кофе
  {
    match:
      /кола|сок|капучино|латте|раф|флэт|коктейль|милкшейк|шейк|лимонад|морс|квас|чай|матча|компот|айран|напит/i,
    slug: "drink",
  },
  // Десерты
  {
    match:
      /пирожок|морожен|маффин|брауни|чизкейк|тирамису|медовик|панна-котта|вареники с вишней|десерт/i,
    slug: "dessert",
  },
  // Супы
  {
    match:
      /борщ|солянк|уха|лапша|крем-суп|бульон|том ям|рамен|мисо|харчо|фо бо|кимчи|лагман|шурпа|суп/i,
    slug: "soup",
  },
  // Салаты и холодные закуски
  {
    match: /салат|оливье|капрезе|тартар|баклажан|цезарь с тигров/i,
    slug: "salad",
  },
  // Суши и роллы
  {
    match: /филадельф|калифорн|дракон|спайси тунец|запечённый ролл|суши|роллы/i,
    slug: "sushi-rolls",
  },
  // Пицца
  {
    match:
      /пепперони|маргарита|сырная|четыре сыра|цыплёнок барбекю|мясная|груша и горгонзола|пицца/i,
    slug: "pizza",
  },
  // Паста и ризотто
  {
    match: /карбонара|тальятелле|пенне|ризотто|паста/i,
    slug: "pasta",
  },
  // Блины и сырники
  {
    match: /блин|сырник/i,
    slug: "blini",
  },
  // Печёный картофель
  {
    match: /клубень|печёный картоф/i,
    slug: "baked-potato",
  },
  // Грузинская / восточная выпечка и хинкали
  {
    match: /хачапури|кубдари|хинкали|манты|самса/i,
    slug: "khachapuri-khinkali",
  },
  // Курица в панировке, баскеты, крылья, наггетсы
  {
    match: /баскет|крылыш|крылья|стрипс|наггетс/i,
    slug: "chicken-bucket",
  },
  // Куриные бургеры, твистеры, фишбургер
  {
    match: /чикен|шефбургер|боксмастер|твистер|шефролл|цезарь ролл|фиш бургер/i,
    slug: "burger-chicken",
  },
  // Говяжьи бургеры
  {
    match: /биг хит|гранд|воппер|стейкхаус|биг кинг|чизбургер|бургер|брянский парень/i,
    slug: "burger-beef",
  },
  // Картофель фри, снэки, сэндвичи
  {
    match:
      /фри|по-деревенски|из печи|батат|сырные палоч|луковые кольц|медальон|додстер|дэнвич|сэндвич/i,
    slug: "fries-snacks",
  },
  // Азиатский вок и стритфуд
  {
    match: /удон|пад тай|кисло-сладк|корн-дог|токпокки|вок/i,
    slug: "asian-wok",
  },
  // Горячие мясные/рыбные блюда
  {
    match:
      /бефстроганов|котлет|пельмен|стейк|утин|куриная грудка|плов|шашлык|люля|оджахури|чашушули/i,
    slug: "hot-meat",
  },
];

export function dishImageFor(
  item: { name: string; imageUrl?: string | null },
  categoryName = "",
): string {
  if (item.imageUrl) return item.imageUrl;
  const text = `${item.name} ${categoryName}`;
  const found = DISH_RULES.find((rule) => rule.match.test(text));
  const slug = found?.slug ?? "hot-meat";
  return `/food/dishes/${slug}.png`;
}
