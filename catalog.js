// Каталог Life.Balance. Файлы фотографий лежат в папке images.
// Первый доступный снимок используется в каталоге. Цена null обозначает запрос цены.
window.LB_PRODUCTS = [
  {
    id: 'garmin',
    category: 'Смарт-часы',
    tag: 'АНАЛОГ',
    title: 'Смарт-часы в стиле Tactix 8',
    subtitle: 'Массивный корпус и силиконовый ремешок.',
    specs: [
      ['Размер корпуса', '51 мм'],
      ['Диагональ экрана', '1,53″'],
      ['Подключение', 'Bluetooth']
    ],
    aliases: 'гармин tactix тактикс',
    images: ['images/garmin-main.webp', 'images/garmin-closeup.webp', 'images/garmin-box.webp'],
    price: 5900
  },
  {
    id: 'glasses',
    category: 'Смарт-очки',
    tag: 'АНАЛОГ',
    title: 'Смарт-очки с камерой и кейсом',
    subtitle: 'Съёмка видео и зарядный кейс. Параметры уточняйте до заказа.',
    specs: [
      ['Формат съёмки', 'Full HD'],
      ['Частота кадров', '30 кадров/с'],
      ['В комплекте', 'Зарядный кейс']
    ],
    aliases: 'видео видеосъемка гарнитура',
    images: ['images/glasses-main.webp', 'images/glasses-video.webp', 'images/glasses-charging.webp'],
    price: 13400
  },
  {
    id: 'dryer',
    category: 'Для ухода',
    tag: 'АНАЛОГ',
    title: 'Фен в стиле Supersonic HD15',
    subtitle: 'Модель в цвете Ceramic Pop с комплектом насадок.',
    specs: [
      ['Мощность', '1500 Вт'],
      ['Режимы', '4 режима'],
      ['Комплектация', '4 насадки']
    ],
    aliases: 'волосы укладка супершоник',
    images: ['images/dryer-main.webp', 'images/dryer-overview.webp', 'images/dryer-attachments.webp', 'images/dryer-airflow.webp', 'images/dryer-speeds.webp', 'images/dryer-heat.webp', 'images/dryer-cool.webp'],
    price: 9500
  },
  {
    id: 'ultra',
    category: 'Смарт-часы',
    tag: 'АНАЛОГ',
    title: 'Смарт-часы в стиле Watch Ultra 3',
    subtitle: 'Крупный дисплей и яркий оранжевый ремешок.',
    specs: [
      ['Диагональ экрана', '2,02″'],
      ['Подключение', 'Bluetooth'],
      ['Влагозащита', 'Уточнить']
    ],
    aliases: 'ультра ватч трекер',
    images: ['images/ultra-main.webp', 'images/ultra-details.webp', 'images/ultra-box.webp'],
    price: 2600
  },
  {
    id: 'vacuum',
    category: 'Для дома',
    tag: 'АНАЛОГ',
    title: 'Беспроводной пылесос в стиле V15s',
    subtitle: 'Вертикальная модель с насадками для уборки.',
    specs: [
      ['Мощность', '220 Вт заявлено'],
      ['Время работы', 'До 60 мин заявлено'],
      ['Комплектация', '6 насадок']
    ],
    aliases: 'уборка вертикальный пылесос',
    images: ['images/vacuum-main.webp', 'images/vacuum-floorhead.webp', 'images/vacuum-attachments.webp'],
    price: 23700
  }
];

window.LB_CONTACTS = {
  telegram: 'life_balance011',
  whatsapp: '79187305510',
  phone: '+7 918 730-55-10',
  email: 'muradmustafayev1998mm@gmail.com'
};
