/* ==========================================================================
   HOLOGRAPHIC EARTH — interactive 3D Earth terminal
   Three.js 0.183 · orthographic stage (1280 × 720) · local assets only.

   Coordinate convention inside this file:
     · For a geographic coordinate (lat, lon) the rest-pose unit direction is
         p = ( cos(lat) cos(lon),  sin(lat), -cos(lat) sin(lon) )
       (this is the Blender-built, Y-up glTF space used by the GLB).
     · The viewing axis is the point currently facing the camera (+Z):
         Q = Rx(lat) · Ry(-90° - lon)  /  local = Q⁻¹ · (0, 0, 1)
       which keeps north upright while the Earth turns.
   ========================================================================== */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/* ------------------------------------------------------------------ constants */
const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const W = 1280;
const H = 720;
const BASE_R = 238;            // px per world unit at zoom 1  → Earth 476 px across
const CENTER_Y = 334;          // screen y of the Earth centre
const Y_SHIFT = H / 2 - CENTER_Y;
const ZOOM_MIN = 0.82;
const ZOOM_MAX = 4.0;
const ZOOM_STEP = 0.2;
const HW_SCALE = 0.88;         // fixed frame around the Earth
const GYRO_SCALE = 0.9;        // orbits, scaled together with the Earth
const PROJ_SCALE = 0.92;
const INIT_LAT = 43.7946;      // Urumqi · Tianshan District
const INIT_LON = 87.6316;
const HOME_DISTRICT = Object.freeze({
  lat: 43.7946, lon: 87.6316, zh: '乌鲁木齐 · 天山区', en: 'URUMQI · TIANSHAN DIST.',
  region: '中国 · 新疆维吾尔自治区 · 乌鲁木齐市', tz: 'Asia/Shanghai',
});
// Labelled as the nearest listed city only while genuinely nearby (and on land
// for non-city-centre clicks). Outside this radius the country / sea lookup wins.
const CITY_RADIUS_KM = 50;
const R_EARTH = 6371;
const BASE_EXPOSURE = 0.94;
const BRIGHT_MIN = 0.65;
const BRIGHT_MAX = 1.35;
const BRIGHT_STEP = 0.05;

const $ = (id) => document.getElementById(id);
const dom = {
  gl: $('gl'), stage: $('stage'), readout: $('readout'), readEmpty: $('readEmpty'), readData: $('readData'),
  rPlace: $('rPlace'), rPlaceLatin: $('rPlaceLatin'), rLat: $('rLat'), rLon: $('rLon'), rDms: $('rDms'),
  rRegion: $('rRegion'), rTime: $('rTime'), rAlt: $('rAlt'), rZoom: $('rZoom'),
  rUtm: $('rUtm'), rMgrs: $('rMgrs'),
  axisLat: $('axisLat'), axisLon: $('axisLon'), axisPlace: $('axisPlace'), axisAlt: $('axisAlt'),
  zoomRange: $('zoomRange'), zoomVal: $('zoomVal'), clock: $('clock'), soundBtn: $('soundBtn'),
  soundLabel: $('soundLabel'), loader: $('loader'), loaderBar: $('loaderBar'), loaderMsg: $('loaderMsg'), loaderPct: $('loaderPct'),
  voiceBtn: $('voiceBtn'), voiceLabel: $('voiceLabel'),
  langSwitch: $('langSwitch'), langOpts: [...document.querySelectorAll('.lang-opt')],
  searchWrap: $('searchWrap'), searchInput: $('searchInput'), searchClear: $('searchClear'), searchResults: $('searchResults'),
  captions: $('captions'), capMeta: $('capMeta'), capTag: $('capTag'), capEn: $('capEn'), capZh: $('capZh'), capBar: $('capBar'),
  brightRange: $('brightRange'), brightVal: $('brightVal'), brightUp: $('brightUp'), brightDown: $('brightDown'),
  themeSwitch: $('themeSwitch'), themeOpts: [...document.querySelectorAll('.theme-opt')], milCss: $('milCss'),
  metaTheme: document.querySelector('meta[name="theme-color"]'),
  fatal: $('fatal'), fatalMsg: $('fatalMsg'),
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smoothstep = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/* ------------------------------------------------------------------ dual-theme copy
   tech      全息主题 —— 青蓝粒子全息地球，深空观测 HUD
   military  写实主题 —— 真实地球（Blue Marble + 夜间灯光），战区态势图/地图折页 */
const THEME_COPY = {
  tech: {
    title: '地球 ONLINE · 全息世界',
    themeColor: '#050a0d',
    stageLabel: '地球 ONLINE · 可交互三维全息世界地图',
    brandMain: 'EARTH ONLINE',
    brandSub: 'WORLD SERVER TERMINAL',
    live: 'LIVE · 全球同服 · 约 81 亿玩家在线',
    eyebrowMain: 'EARTH ONLINE',
    eyebrowZh: '世界地图 · 全息视角',
    heroTitle: '地球\nONLINE',
    heroLatin: 'HOLOGRAPHIC WORLD · 3D',
    heroCopy: '欢迎登录地球 Online。这颗 45 亿岁的服务器仍在运行——拖动世界，缩放地图，点选任意坐标，看看你此刻在线的地方。',
    axisLabelEn: 'YOUR CURRENT VIEW AXIS',
    axisLabelZh: '当前视轴',
    hintDrag: '拖动旋转世界',
    hintScroll: '滚轮 / 双指缩放地图',
    hintClick: '点击地表读取坐标',
    readoutHeadMain: 'WORLD COORDINATE',
    readoutHeadZh: '世界坐标',
    emptyTitle: '选择世界坐标',
    emptyLatin: 'SELECT A LOCATION ON EARTH',
    emptyCopy: '点击地球上的任意位置，或拖动世界自由探索——游戏仍在进行，而你在其中。',
  },
  military: {
    title: '地球 ONLINE · 真实战区地图',
    themeColor: '#050a09',
    stageLabel: '地球 ONLINE · 真实卫星影像三维战区地图',
    brandMain: 'EARTH ONLINE',
    brandSub: 'TACTICAL WORLD MAP',
    live: 'LIVE · 全球同服 · 写实视角已接入',
    eyebrowMain: 'EARTH ONLINE',
    eyebrowZh: '世界地图 · 写实视角',
    heroTitle: '地球\nONLINE',
    heroLatin: 'REAL EARTH · TACTICAL MAP',
    heroCopy: '地球 Online 战区地图已载入。真实卫星影像叠加夜间灯光与经纬网格，拖动、缩放、点选任意坐标，调取经纬度、UTM 与 MGRS。',
    axisLabelEn: 'PRIMARY VIEW AXIS',
    axisLabelZh: '当前视轴',
    hintDrag: '拖动旋转真实地球',
    hintScroll: '滚轮 / 双指调整视距',
    hintClick: '点选地表标定参考点',
    readoutHeadMain: 'TACTICAL READOUT',
    readoutHeadZh: '战区读数',
    emptyTitle: '等待标定目标',
    emptyLatin: 'AWAITING REFERENCE',
    emptyCopy: '点选地球任意位置，调取经纬度、UTM 与 MGRS；或拖动卫星地球自由勘察。',
  },
};

/* ------------------------------------------------------------------ world gazetteer
   [lat, lon, 中文名, English, 国家, Country(EN), 大洲, IANA timezone] */
const CITY_ROWS = [
  [35.68, 139.69, '东京', 'Tokyo', '日本', 'Japan', '亚洲', 'Asia/Tokyo'],
  [37.57, 126.98, '首尔', 'Seoul', '韩国', 'South Korea', '亚洲', 'Asia/Seoul'],
  [39.90, 116.40, '北京', 'Beijing', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [31.23, 121.47, '上海', 'Shanghai', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [22.32, 114.17, '香港', 'Hong Kong', '中国', 'China', '亚洲', 'Asia/Hong_Kong'],
  [25.03, 121.57, '台北', 'Taipei', '中国', 'China', '亚洲', 'Asia/Taipei'],
  [14.60, 120.98, '马尼拉', 'Manila', '菲律宾', 'Philippines', '亚洲', 'Asia/Manila'],
  [13.76, 100.50, '曼谷', 'Bangkok', '泰国', 'Thailand', '亚洲', 'Asia/Bangkok'],
  [1.35, 103.82, '新加坡', 'Singapore', '新加坡', 'Singapore', '亚洲', 'Asia/Singapore'],
  [-6.21, 106.85, '雅加达', 'Jakarta', '印度尼西亚', 'Indonesia', '亚洲', 'Asia/Jakarta'],
  [21.03, 105.85, '河内', 'Hanoi', '越南', 'Vietnam', '亚洲', 'Asia/Ho_Chi_Minh'],
  [10.82, 106.63, '胡志明市', 'Ho Chi Minh City', '越南', 'Vietnam', '亚洲', 'Asia/Ho_Chi_Minh'],
  [11.56, 104.93, '金边', 'Phnom Penh', '柬埔寨', 'Cambodia', '亚洲', 'Asia/Phnom_Penh'],
  [17.98, 102.63, '万象', 'Vientiane', '老挝', 'Laos', '亚洲', 'Asia/Vientiane'],
  [16.84, 96.17, '仰光', 'Yangon', '缅甸', 'Myanmar', '亚洲', 'Asia/Yangon'],
  [3.14, 101.69, '吉隆坡', 'Kuala Lumpur', '马来西亚', 'Malaysia', '亚洲', 'Asia/Kuala_Lumpur'],
  [28.61, 77.21, '新德里', 'New Delhi', '印度', 'India', '亚洲', 'Asia/Kolkata'],
  [19.08, 72.88, '孟买', 'Mumbai', '印度', 'India', '亚洲', 'Asia/Kolkata'],
  [24.86, 67.01, '卡拉奇', 'Karachi', '巴基斯坦', 'Pakistan', '亚洲', 'Asia/Karachi'],
  [25.20, 55.27, '迪拜', 'Dubai', '阿联酋', 'UAE', '亚洲', 'Asia/Dubai'],
  [35.69, 51.39, '德黑兰', 'Tehran', '伊朗', 'Iran', '亚洲', 'Asia/Tehran'],
  [24.71, 46.68, '利雅得', 'Riyadh', '沙特阿拉伯', 'Saudi Arabia', '亚洲', 'Asia/Riyadh'],
  [41.01, 28.98, '伊斯坦布尔', 'Istanbul', '土耳其', 'Türkiye', '欧洲', 'Europe/Istanbul'],
  [55.76, 37.62, '莫斯科', 'Moscow', '俄罗斯', 'Russia', '欧洲', 'Europe/Moscow'],
  [30.04, 31.24, '开罗', 'Cairo', '埃及', 'Egypt', '非洲', 'Africa/Cairo'],
  [6.52, 3.38, '拉各斯', 'Lagos', '尼日利亚', 'Nigeria', '非洲', 'Africa/Lagos'],
  [-1.29, 36.82, '内罗毕', 'Nairobi', '肯尼亚', 'Kenya', '非洲', 'Africa/Nairobi'],
  [-26.20, 28.05, '约翰内斯堡', 'Johannesburg', '南非', 'South Africa', '非洲', 'Africa/Johannesburg'],
  [-33.92, 18.42, '开普敦', 'Cape Town', '南非', 'South Africa', '非洲', 'Africa/Johannesburg'],
  [48.86, 2.35, '巴黎', 'Paris', '法国', 'France', '欧洲', 'Europe/Paris'],
  [51.51, -0.13, '伦敦', 'London', '英国', 'United Kingdom', '欧洲', 'Europe/London'],
  [52.52, 13.40, '柏林', 'Berlin', '德国', 'Germany', '欧洲', 'Europe/Berlin'],
  [40.42, -3.70, '马德里', 'Madrid', '西班牙', 'Spain', '欧洲', 'Europe/Madrid'],
  [41.90, 12.50, '罗马', 'Rome', '意大利', 'Italy', '欧洲', 'Europe/Rome'],
  [59.33, 18.07, '斯德哥尔摩', 'Stockholm', '瑞典', 'Sweden', '欧洲', 'Europe/Stockholm'],
  [52.23, 21.01, '华沙', 'Warsaw', '波兰', 'Poland', '欧洲', 'Europe/Warsaw'],
  [50.45, 30.52, '基辅', 'Kyiv', '乌克兰', 'Ukraine', '欧洲', 'Europe/Kyiv'],
  [40.71, -74.01, '纽约', 'New York', '美国', 'United States', '北美洲', 'America/New_York'],
  [41.88, -87.63, '芝加哥', 'Chicago', '美国', 'United States', '北美洲', 'America/Chicago'],
  [43.65, -79.38, '多伦多', 'Toronto', '加拿大', 'Canada', '北美洲', 'America/Toronto'],
  [49.28, -123.12, '温哥华', 'Vancouver', '加拿大', 'Canada', '北美洲', 'America/Vancouver'],
  [34.05, -118.24, '洛杉矶', 'Los Angeles', '美国', 'United States', '北美洲', 'America/Los_Angeles'],
  [37.77, -122.42, '旧金山', 'San Francisco', '美国', 'United States', '北美洲', 'America/Los_Angeles'],
  [29.76, -95.37, '休斯敦', 'Houston', '美国', 'United States', '北美洲', 'America/Chicago'],
  [19.43, -99.13, '墨西哥城', 'Mexico City', '墨西哥', 'Mexico', '北美洲', 'America/Mexico_City'],
  [25.76, -80.19, '迈阿密', 'Miami', '美国', 'United States', '北美洲', 'America/New_York'],
  [4.71, -74.07, '波哥大', 'Bogotá', '哥伦比亚', 'Colombia', '南美洲', 'America/Bogota'],
  [-12.05, -77.04, '利马', 'Lima', '秘鲁', 'Peru', '南美洲', 'America/Lima'],
  [-23.55, -46.63, '圣保罗', 'São Paulo', '巴西', 'Brazil', '南美洲', 'America/Sao_Paulo'],
  [-22.91, -43.17, '里约热内卢', 'Rio de Janeiro', '巴西', 'Brazil', '南美洲', 'America/Sao_Paulo'],
  [-34.60, -58.38, '布宜诺斯艾利斯', 'Buenos Aires', '阿根廷', 'Argentina', '南美洲', 'America/Argentina/Buenos_Aires'],
  [-33.45, -70.67, '圣地亚哥', 'Santiago', '智利', 'Chile', '南美洲', 'America/Santiago'],
  [-33.87, 151.21, '悉尼', 'Sydney', '澳大利亚', 'Australia', '大洋洲', 'Australia/Sydney'],
  [-37.81, 144.96, '墨尔本', 'Melbourne', '澳大利亚', 'Australia', '大洋洲', 'Australia/Melbourne'],
  [-31.95, 115.86, '珀斯', 'Perth', '澳大利亚', 'Australia', '大洋洲', 'Australia/Perth'],
  [-36.85, 174.76, '奥克兰', 'Auckland', '新西兰', 'New Zealand', '大洋洲', 'Pacific/Auckland'],
  [21.31, -157.86, '檀香山', 'Honolulu', '美国', 'United States', '北美洲', 'Pacific/Honolulu'],
  [61.22, -149.90, '安克雷奇', 'Anchorage', '美国', 'United States', '北美洲', 'America/Anchorage'],
  [64.15, -21.94, '雷克雅未克', 'Reykjavik', '冰岛', 'Iceland', '欧洲', 'Atlantic/Reykjavik'],
  [59.91, 10.75, '奥斯陆', 'Oslo', '挪威', 'Norway', '欧洲', 'Europe/Oslo'],
  [60.17, 24.94, '赫尔辛基', 'Helsinki', '芬兰', 'Finland', '欧洲', 'Europe/Helsinki'],
  [53.35, -6.26, '都柏林', 'Dublin', '爱尔兰', 'Ireland', '欧洲', 'Europe/Dublin'],
  [38.72, -9.14, '里斯本', 'Lisbon', '葡萄牙', 'Portugal', '欧洲', 'Europe/Lisbon'],
  [37.98, 23.73, '雅典', 'Athens', '希腊', 'Greece', '欧洲', 'Europe/Athens'],
  [9.03, 38.74, '亚的斯亚贝巴', 'Addis Ababa', '埃塞俄比亚', 'Ethiopia', '非洲', 'Africa/Addis_Ababa'],
  [33.57, -7.59, '卡萨布兰卡', 'Casablanca', '摩洛哥', 'Morocco', '非洲', 'Africa/Casablanca'],
  [14.72, -17.47, '达喀尔', 'Dakar', '塞内加尔', 'Senegal', '非洲', 'Africa/Dakar'],
  [43.24, 76.89, '阿拉木图', 'Almaty', '哈萨克斯坦', 'Kazakhstan', '亚洲', 'Asia/Almaty'],
  [47.89, 106.91, '乌兰巴托', 'Ulaanbaatar', '蒙古', 'Mongolia', '亚洲', 'Asia/Ulaanbaatar'],
  [27.72, 85.32, '加德满都', 'Kathmandu', '尼泊尔', 'Nepal', '亚洲', 'Asia/Kathmandu'],
  [22.57, 88.36, '加尔各答', 'Kolkata', '印度', 'India', '亚洲', 'Asia/Kolkata'],
  [30.57, 104.07, '成都', 'Chengdu', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [34.26, 108.94, '西安', "Xi'an", '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [30.57, 114.38, '武汉', 'Wuhan', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [23.13, 113.26, '广州', 'Guangzhou', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [22.54, 114.06, '深圳', 'Shenzhen', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [39.04, 125.76, '平壤', 'Pyongyang', '朝鲜', 'North Korea', '亚洲', 'Asia/Pyongyang'],
  [41.30, 69.24, '塔什干', 'Tashkent', '乌兹别克斯坦', 'Uzbekistan', '亚洲', 'Asia/Tashkent'],
  [33.31, 44.36, '巴格达', 'Baghdad', '伊拉克', 'Iraq', '亚洲', 'Asia/Baghdad'],
  [34.56, 69.21, '喀布尔', 'Kabul', '阿富汗', 'Afghanistan', '亚洲', 'Asia/Kabul'],
  [29.56, 106.55, '重庆', 'Chongqing', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [32.06, 118.80, '南京', 'Nanjing', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [30.27, 120.15, '杭州', 'Hangzhou', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [45.80, 126.53, '哈尔滨', 'Harbin', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [34.75, 113.63, '郑州', 'Zhengzhou', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [25.04, 102.71, '昆明', 'Kunming', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [43.83, 87.62, '乌鲁木齐', 'Ürümqi', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [29.65, 91.13, '拉萨', 'Lhasa', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [40.84, 111.75, '呼和浩特', 'Hohhot', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [41.80, 123.43, '沈阳', 'Shenyang', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [36.07, 120.38, '青岛', 'Qingdao', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [24.48, 118.09, '厦门', 'Xiamen', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [22.82, 108.37, '南宁', 'Nanning', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [28.23, 112.94, '长沙', 'Changsha', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [31.82, 117.23, '合肥', 'Hefei', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [26.07, 119.30, '福州', 'Fuzhou', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [28.68, 115.86, '南昌', 'Nanchang', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [26.65, 106.63, '贵阳', 'Guiyang', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [20.04, 110.34, '海口', 'Haikou', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [37.87, 112.55, '太原', 'Taiyuan', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [38.04, 114.51, '石家庄', 'Shijiazhuang', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [36.65, 117.12, '济南', 'Jinan', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [38.91, 121.61, '大连', 'Dalian', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [36.06, 103.83, '兰州', 'Lanzhou', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [38.49, 106.23, '银川', 'Yinchuan', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [36.62, 101.78, '西宁', 'Xining', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [43.82, 125.32, '长春', 'Changchun', '中国', 'China', '亚洲', 'Asia/Shanghai'],
];
// Extra provincial capitals + major cities (especially Xinjiang) so locating
// a city by name or pinyin does not depend on a small hand-picked list.
CITY_ROWS.push(
  [39.13, 117.20, '天津', 'Tianjin', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [22.20, 113.54, '澳门', 'Macau', '中国', 'China', '亚洲', 'Asia/Macau'],
  [31.30, 120.58, '苏州', 'Suzhou', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [31.49, 120.31, '无锡', 'Wuxi', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [29.87, 121.55, '宁波', 'Ningbo', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [27.99, 120.70, '温州', 'Wenzhou', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [24.87, 118.68, '泉州', 'Quanzhou', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [23.02, 113.75, '东莞', 'Dongguan', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [23.02, 113.12, '佛山', 'Foshan', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [22.27, 113.58, '珠海', 'Zhuhai', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [18.25, 109.51, '三亚', 'Sanya', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [25.27, 110.29, '桂林', 'Guilin', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [39.47, 75.99, '喀什', 'Kashgar', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [43.92, 81.32, '伊宁', 'Yining', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [42.95, 89.19, '吐鲁番', 'Turpan', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [45.58, 84.89, '克拉玛依', 'Karamay', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [42.83, 93.51, '哈密', 'Hami', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [41.17, 80.26, '阿克苏', 'Aksu', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [41.73, 86.15, '库尔勒', 'Korla', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [44.31, 86.08, '石河子', 'Shihezi', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [44.01, 87.31, '昌吉', 'Changji', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [47.85, 88.14, '阿勒泰', 'Altay', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [37.11, 79.92, '和田', 'Hotan', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [46.75, 82.98, '塔城', 'Tacheng', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [44.85, 82.07, '博乐', 'Bole', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [34.69, 135.50, '大阪', 'Osaka', '日本', 'Japan', '亚洲', 'Asia/Tokyo'],
  [35.18, 129.08, '釜山', 'Busan', '韩国', 'South Korea', '亚洲', 'Asia/Seoul'],
  [29.27, 117.18, '景德镇', 'Jingdezhen', '中国', 'China', '亚洲', 'Asia/Shanghai'],
  [28.455, 117.943, '上饶', 'Shangrao', '中国', 'China', '亚洲', 'Asia/Shanghai'],
);
// Sub-city districts are first-class search entries; override forces the
// district label instead of letting nearestCity fall back to Urumqi city.
// All eight county-level divisions of Urumqi are listed (also drawn by the
// planar lock map from assets/geo/urumqi-districts.json).
const URUMQI_DISTRICTS = [
  { name: '天山区', en: 'TIANSHAN', full: 'URUMQI · TIANSHAN DIST.', lat: 43.796428, lon: 87.620116,
    aliases: ['乌鲁木齐天山区', '乌鲁木齐市天山区', '天山区', '乌市天山区', 'tianshan district', 'urumqi tianshan', 'tianshanqu', 'wulumuqitianshanqu', 'wlmqtsq'] },
  { name: '沙依巴克区', en: 'SAYBAGH', full: 'URUMQI · SAYBAGH DIST.', lat: 43.788872, lon: 87.596639,
    aliases: ['沙巴克区', '沙依巴克', '沙区', 'saybagh', 'saybagh district', 'shayibake', 'shayibakequ', 'wlmqsybkq'] },
  { name: '新市区', en: 'XINSHI', full: 'URUMQI · XINSHI DIST.', lat: 43.870882, lon: 87.560653,
    aliases: ['乌鲁木齐新市区', '高新市区', '高新区新市区', 'xinshi', 'xinshi district', 'xinshiqu', 'wlmqxinshiqu'] },
  { name: '水磨沟区', en: 'SHUIMOGOU', full: 'URUMQI · SHUIMOGOU DIST.', lat: 43.816747, lon: 87.613093,
    aliases: ['水磨沟', '水区', 'shuimogou', 'shuimogou district', 'shuimogouqu', 'wlmqsmgq'] },
  { name: '头屯河区', en: 'TOUTUNHE', full: 'URUMQI · TOUTUNHE DIST.', lat: 43.876053, lon: 87.425823,
    aliases: ['头区', '头屯河', 'toutunhe', 'toutunhe district', 'toutunhequ', 'wlmqtthq'] },
  { name: '达坂城区', en: 'DABANCHENG', full: 'URUMQI · DABANCHENG DIST.', lat: 43.36181, lon: 88.30994,
    aliases: ['达坂城', '达区', 'dabancheng', 'dabancheng district', 'dabanchengqu', 'wlmqdbcq'] },
  { name: '米东区', en: 'MIDONG', full: 'URUMQI · MIDONG DIST.', lat: 43.960982, lon: 87.691801,
    aliases: ['米泉', '米东', 'midong', 'midong district', 'midongqu', 'wlmqmdq'] },
  { name: '乌鲁木齐县', en: 'URUMQI COUNTY', full: 'URUMQI · URUMQI COUNTY', lat: 43.38505, lon: 87.350611,
    aliases: ['乌鲁木齐县', '乌县', '南山', 'urumqi county', 'wulumuqixian', 'wlmqx'] },
];
// Priority campus overlays. These OSM campus parcels carry no useful name tag on
// standard tiles, so the school name, grounds and sports fields are drawn above
// the real basemap. Urumqi Daguanghua uses OSM ways 1019857693 + 37804094; Wuhan
// UEST's outline is the verified Baidu campus polyline (converted to WGS 84) and
// its two pitches are OSM ways 1270366844 + 1270366845.
const FOCUS_SCHOOLS = Object.freeze([
  Object.freeze({
    key: 'school:大光华',
    name: '乌鲁木齐市大光华高级中学',
    en: 'URUMQI DAGUANGHUA SENIOR HIGH SCHOOL',
    enShort: 'DAGUANGHUA SENIOR HIGH SCHOOL',
    address: '新市区 · 乌昌路 2456 号',
    shortAddr: '乌昌路 2456 号',
    lat: 43.9275292, lon: 87.4408672,
    tz: 'Asia/Shanghai',
    region: '中国 · 新疆 · 乌鲁木齐市 · 新市区',
    override: Object.freeze({
      zh: '乌鲁木齐市大光华高级中学',
      en: 'URUMQI DAGUANGHUA SENIOR HIGH SCHOOL',
      region: '中国 · 新疆 · 乌鲁木齐市 · 新市区',
    }),
    campus: Object.freeze([
      [87.4365802, 43.9259934], [87.4385865, 43.9242625], [87.4450774, 43.9289761],
      [87.4446268, 43.9297951], [87.4431677, 43.9307378], [87.4365802, 43.9259934],
    ]),
    track: Object.freeze([
      [87.440671, 43.927696], [87.441547, 43.928295], [87.441676, 43.928339], [87.441822, 43.928351],
      [87.441968, 43.928339], [87.442096, 43.928277], [87.442216, 43.928202], [87.442234, 43.928104],
      [87.442242, 43.927955], [87.442199, 43.927881], [87.441281, 43.927220], [87.441161, 43.927189],
      [87.440963, 43.927189], [87.440843, 43.927220], [87.440731, 43.927281], [87.440637, 43.927393],
      [87.440611, 43.927547], [87.440671, 43.927696],
    ]),
    aliases: ['大光华', '大光华中学', '大光华高中', '大光华高级中学', '乌鲁木齐大光华', '乌鲁木齐市大光华高级中学',
      '乌市大光华', '乌昌路2456号', 'daguanhua', 'daguanghua', 'daguanhuagaozhong', 'urumqi daguanghua'],
  }),
  Object.freeze({
    key: 'school:武汉工程科技学院',
    name: '武汉工程科技学院',
    en: 'WUHAN UNIVERSITY OF ENGINEERING SCIENCE',
    enShort: 'WUHAN UNIV. OF ENGINEERING SCIENCE',
    address: '江夏区 · 纸坊街熊廷弼街特 8 号',
    shortAddr: '江夏区 · 熊廷弼街 8 号',
    lat: 30.3511265, lon: 114.3332432,
    tz: 'Asia/Shanghai',
    radiusKm: 0.5,
    region: '中国 · 湖北 · 武汉市 · 江夏区',
    override: Object.freeze({
      zh: '武汉工程科技学院',
      en: 'WUHAN UNIVERSITY OF ENGINEERING SCIENCE',
      region: '中国 · 湖北 · 武汉市 · 江夏区',
    }),
    campus: Object.freeze([
      [114.336718, 30.35314], [114.334427, 30.353319], [114.334337, 30.353151], [114.334176, 30.351893],
      [114.334119, 30.351854], [114.332289, 30.35204], [114.332255, 30.352089], [114.332365, 30.352823],
      [114.33234, 30.352869], [114.331677, 30.352971], [114.331107, 30.353112], [114.330585, 30.353177],
      [114.329332, 30.353245], [114.329291, 30.353291], [114.32929, 30.353695], [114.329256, 30.353719],
      [114.329053, 30.353709], [114.329033, 30.353672], [114.329042, 30.353255], [114.329014, 30.353224],
      [114.328913, 30.353216], [114.328888, 30.353174], [114.329067, 30.351902], [114.32906, 30.351558],
      [114.328936, 30.351068], [114.328836, 30.350448], [114.32858, 30.349932], [114.328257, 30.348561],
      [114.328277, 30.348472], [114.328384, 30.348366], [114.328991, 30.348414], [114.329005, 30.348222],
      [114.329043, 30.348152], [114.32956, 30.347752], [114.329614, 30.347787], [114.32976, 30.348242],
      [114.330483, 30.349504], [114.331023, 30.349596], [114.331286, 30.34975], [114.332001, 30.349832],
      [114.332686, 30.350096], [114.333216, 30.350127], [114.333398, 30.35012], [114.333649, 30.350064],
      [114.333923, 30.349913], [114.334228, 30.349661], [114.334442, 30.349575], [114.334456, 30.34953],
      [114.334393, 30.348927], [114.334411, 30.34889], [114.335096, 30.348844], [114.335176, 30.348863],
      [114.337083, 30.350349], [114.338811, 30.351374], [114.338835, 30.35143], [114.338848, 30.352724],
      [114.3388, 30.352932], [114.338664, 30.352967], [114.336718, 30.35314],
    ]),
    tracks: Object.freeze([
      Object.freeze([[114.334435, 30.351999], [114.335578, 30.351948], [114.33545, 30.35042], [114.334169, 30.350463], [114.334435, 30.351999]]),
      Object.freeze([[114.33248, 30.349939], [114.333301, 30.350071], [114.333799, 30.348707], [114.332868, 30.348592], [114.33248, 30.349939]]),
    ]),
    nearby: Object.freeze([
      Object.freeze({ lon: 114.332062, lat: 30.353313, zh: '江夏夜市', en: 'JIANGXIA NIGHT MARKET', tag: '夜市', dx: 8, dy: 12, align: 'left' }),
      Object.freeze({ lon: 114.339192, lat: 30.356246, zh: '纸坊东站', en: 'ZHIFANGDONG STATION', tag: '武咸城际', dx: 8, dy: 12, align: 'left' }),
      Object.freeze({ lon: 114.33688, lat: 30.34725, zh: '大花山', en: 'DAHUA MOUNTAIN', tag: '山体', dx: 12, dy: 12, align: 'left' }),
      Object.freeze({ lon: 114.319088, lat: 30.347678, zh: '纸坊大街站', en: 'ZHIFANG AVENUE', tag: '地铁 7 号线', dx: 0, dy: 16, align: 'center' }),
      Object.freeze({ lon: 114.31817, lat: 30.36052, zh: '北华街站', en: 'BEIHUA STREET', tag: '地铁 7 号线', dx: 10, dy: -10, align: 'left' }),
      Object.freeze({ lon: 114.32265, lat: 30.33415, zh: '青龙山森林公园', en: 'QINGLONG MT. FOREST PARK', tag: '国家森林公园', dx: 10, dy: 14, align: 'left' }),
      Object.freeze({ lon: 114.343264, lat: 30.360343, zh: '大花山运动中心', en: 'DAHUASHAN SPORTS CENTRE', tag: '运动中心', dx: 10, dy: 10, align: 'left' }),
    ]),
    aliases: ['武汉工程科技学院', '武汉工程科技学院江夏校区', '武汉工程科技大学', '武汉工程科技学院南1门', '武汉工程科技学院东门',
      '武汉工程科技学院南门', '熊廷弼街特8号', '熊廷弼街8号', '江夏学院', 'wues', 'wuhan university of engineering science',
      'wuhan university of engineering science school', 'wuhangongchengkejixueyuan', 'wggcxy', 'wgkjxy'],
  }),
]);
const FOCUS_SCHOOL = FOCUS_SCHOOLS[0];
function focusSchoolAt(lat, lon, place) {
  let best = null, bestD = Infinity;
  for (const S of FOCUS_SCHOOLS) {
    const d = haversineKm(lat, lon, S.lat, S.lon);
    if (d <= (S.radiusKm || 0.9) && d < bestD) { best = S; bestD = d; }
  }
  if (!best && place) {
    const p = String(place);
    for (const S of FOCUS_SCHOOLS) if (p.includes(S.name)) { best = S; break; }
  }
  return best;
}
const DISTRICT_ROWS = URUMQI_DISTRICTS.map((d) => [
  d.lat, d.lon, `乌鲁木齐 · ${d.name}`, d.full, '中国 · 新疆维吾尔自治区 · 乌鲁木齐市',
  [`乌鲁木齐${d.name}`, `乌鲁木齐市${d.name}`, ...d.aliases],
]);
const CITIES = CITY_ROWS.map((r) => ({
  lat: r[0], lon: r[1], zh: r[2], en: r[3], country: r[4], countryEn: r[5], continent: r[6], tz: r[7],
  cosLat: Math.cos(r[0] * D2R),
}));

/* ------------------------------------------------------------------ geography helpers */
function haversineKm(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * D2R;
  const dLon = (lon2 - lon1) * D2R;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * D2R) * Math.cos(lat2 * D2R) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}
function nearestCity(lat, lon) {
  let best = null;
  let bestD = Infinity;
  const cosLat = Math.cos(lat * D2R);
  for (const c of CITIES) {
    // fast planar pre-filter in kilometres before the precise haversine
    const dy = (c.lat - lat) * 111.19;
    const dLon = ((c.lon - lon + 540) % 360) - 180;
    const dx = dLon * 111.19 * Math.max(0.05, cosLat);
    const rough = dx * dx + dy * dy;
    if (rough > (CITY_RADIUS_KM + 900) ** 2 && rough > bestD * bestD * 1.9) continue;
    const d = haversineKm(lat, lon, c.lat, c.lon);
    if (d < bestD) { bestD = d; best = c; }
  }
  return { city: best, distKm: bestD };
}
let LAND_MASK = null;
function decodeLandMask(payload) {
  const bin = atob(payload.bits);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  LAND_MASK = { w: payload.w, h: payload.h, step: payload.step, bytes };
}
function isLandAt(lat, lon) {
  if (!LAND_MASK) return true;
  const row = clamp(Math.floor((90 - lat) / LAND_MASK.step), 0, LAND_MASK.h - 1);
  const col = clamp(Math.floor((lon + 180) / LAND_MASK.step), 0, LAND_MASK.w - 1);
  const idx = row * LAND_MASK.w + col;
  return (LAND_MASK.bytes[idx >> 3] & (1 << (idx & 7))) !== 0;
}

/* ---- geography: Natural Earth countries + curated seas ------------------ */
let GEO_FEATURES = null;
let URUMQI_FEATURES = [];
// Baked OSM z10 raster (amber tactical recolour) used under the local-plane HUD.
// Coordinates describe a col×row mosaic; the canvas re-projects each tile into the
// local equirectangular frame so it lines up with the district vectors.
const PLANAR_TILES = { img: null, ready: false, failed: false, z: 10, x0: 758, x1: 765, y0: 367, y1: 377, ver: 0 };
// z11 street-level mosaic for the urban-core detail inset (same recolour recipe).
const PLANAR_CORE = { img: null, ready: false, failed: false, z: 11, x0: 1521, x1: 1523, y0: 745, y1: 747, ver: 0 };
function loadPlanarBasemap() {
  if (PLANAR_TILES.img) return;
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => { PLANAR_TILES.ready = true; PLANAR_TILES.ver++; };
  img.onerror = () => { PLANAR_TILES.failed = true; };
  img.src = './assets/geo/urumqi-osm-z10-amber.webp';
  PLANAR_TILES.img = img;
}
function loadPlanarCore() {
  if (PLANAR_CORE.img) return;
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => { PLANAR_CORE.ready = true; PLANAR_CORE.ver++; };
  img.onerror = () => { PLANAR_CORE.failed = true; };
  img.src = './assets/geo/urumqi-osm-z11-core-amber.webp';
  PLANAR_CORE.img = img;
}
function decodeCountryGeo(payload) {
  GEO_FEATURES = Array.isArray(payload.features) ? payload.features : [];
}
function decodeUrumqiGeo(payload) {
  URUMQI_FEATURES = payload && Array.isArray(payload.features) ? payload.features : [];
}
function urumqiDistrictAt(lat, lon) {
  if (!URUMQI_FEATURES.length || lat < 42.6 || lat > 45.2 || lon < 86.6 || lon > 89.2) return null;
  for (const f of URUMQI_FEATURES) {
    if (pointInFeature(lon, lat, f)) return f;
  }
  return null;
}
// Antimeridian-aware ray-casting on an [lon, lat] ring. Ring longitudes are
// unwrapped sequentially around the ring's first vertex (so a Russian or
// Fijian ring crossing ±180° becomes a continuous 27°…190° path), and the
// tested x is shifted onto the same longitude branch before casting the ray.
function pointInRing(x, y, ring) {
  const n = ring.length;
  if (n < 4) return false;
  const x0 = ring[0][0];
  let tx = x;
  while (tx - x0 > 180) tx -= 360;
  while (x0 - tx > 180) tx += 360;
  let inside = false;
  let prevX = x0;
  let prevY = ring[0][1];
  for (let i = 1; i < n; i++) {
    let curX = ring[i][0];
    const curY = ring[i][1];
    while (curX - prevX > 180) curX -= 360;
    while (prevX - curX > 180) curX += 360;
    if (((curY > y) !== (prevY > y)) && (tx < (curX - prevX) * (y - prevY) / (curY - prevY) + prevX)) inside = !inside;
    prevX = curX;
    prevY = curY;
  }
  // Closing edge back to the first vertex on the same unwrapped branch.
  let closeX = x0;
  while (closeX - prevX > 180) closeX -= 360;
  while (prevX - closeX > 180) closeX += 360;
  const closeY = ring[0][1];
  if ((closeX !== prevX || closeY !== prevY) && ((closeY > y) !== (prevY > y)) &&
      (tx < (closeX - prevX) * (y - prevY) / (closeY - prevY) + prevX)) inside = !inside;
  return inside;
}
function pointInArea(x, y, rings) {
  if (!pointInRing(x, y, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) if (pointInRing(x, y, rings[i])) return false;
  return true;
}
function pointInFeature(x, y, f) {
  const g = f.geometry;
  if (!g) return false;
  if (g.type === 'Polygon') return pointInArea(x, y, g.coordinates);
  if (g.type === 'MultiPolygon') {
    for (const poly of g.coordinates) if (pointInArea(x, y, poly)) return true;
  }
  return false;
}
function countryAt(lat, lon) {
  if (!GEO_FEATURES) return null;
  for (const f of GEO_FEATURES) {
    const b = f.bbox;
    if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) continue;
    if (pointInFeature(lon, lat, f)) return f;
  }
  return null;
}
function countryNear(lat, lon) {
  // A land-mask cell can be slightly larger than a coastline. When the mask
  // says "land" but the exact point fell a few kilometres offshore in the
  // country polygons, look at a small ring of neighbours.
  for (const r of [0.12, 0.24, 0.42]) {
    let best = null, bestD = Infinity;
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      const la = clamp(lat + Math.sin(a) * r, -89.8, 89.8);
      const lo = (((lon + Math.cos(a) * r / Math.max(0.2, Math.cos(lat * D2R)) + 540) % 360) - 180);
      const g = countryAt(la, lo);
      if (!g) continue;
      const dd = (la - lat) ** 2 + ((lo - lon) * Math.cos(lat * D2R)) ** 2;
      if (dd < bestD) { bestD = dd; best = g; }
    }
    if (best) return best;
  }
  return null;
}

// Named marginal / enclosed seas. Each area is [zh, en, parent ocean, kind, polygons].
// Polygons are deliberately simple; land (country lookup) always takes precedence.
const MARINE_AREAS = [
  ['渤海', 'BOHAI SEA', '太平洋', '边缘海', [[[117.2, 37.0], [122.5, 37.0], [122.5, 41.2], [117.2, 41.2]]]],
  ['黄海', 'YELLOW SEA', '太平洋', '边缘海', [[[117.0, 33.0], [126.8, 33.0], [126.8, 40.5], [117.0, 40.5]]]],
  ['泰国湾', 'GULF OF THAILAND', '太平洋', '边缘海', [[[99.0, 6.0], [105.0, 6.0], [105.0, 13.8], [99.0, 13.8]]]],
  ['北部湾', 'GULF OF TONKIN', '太平洋', '边缘海', [[[105.5, 17.0], [110.8, 17.0], [110.8, 21.8], [105.5, 21.8]]]],
  ['台湾海峡', 'TAIWAN STRAIT', '太平洋', '海峡', [[[117.8, 22.8], [120.8, 22.8], [120.8, 26.0], [117.8, 26.0]]]],
  ['南海', 'SOUTH CHINA SEA', '太平洋', '边缘海', [[[104.5, 0.0], [121.5, 0.0], [121.5, 23.8], [104.5, 23.8]]]],
  ['东海', 'EAST CHINA SEA', '太平洋', '边缘海', [[[118.0, 23.5], [128.0, 23.5], [128.0, 34.5], [121.0, 34.5], [121.0, 28.5], [118.0, 28.5]]]],
  // East boundary follows the Japanese arc (Kyushu → Honshu → Hokkaido) so
  // the Pacific side of Japan is never caught by the Sea of Japan polygon.
  ['日本海', 'SEA OF JAPAN', '太平洋', '边缘海', [[[126.5, 33.5], [129.5, 33.5], [131.2, 34.2], [132.8, 35.5], [135.0, 36.0], [137.2, 37.2], [139.2, 38.8], [140.4, 41.0], [141.4, 43.2], [142.0, 45.5], [142.2, 48.5], [142.0, 51.8], [126.5, 51.8]]]],
  // Sea of Okhotsk: follows the Kuril arc and Kamchatka; the open Pacific east
  // of the Kurils belongs to the open-ocean lookup.
  ['鄂霍次克海', 'SEA OF OKHOTSK', '太平洋', '边缘海', [[[141.0, 46.0], [142.5, 54.0], [141.0, 58.5], [143.0, 60.2], [150.0, 61.2], [158.0, 60.5], [162.5, 58.0], [161.5, 55.0], [158.5, 52.5], [156.0, 51.0], [152.5, 47.5], [148.5, 44.5], [145.0, 43.5], [141.5, 45.0]]]],
  ['白令海', 'BERING SEA', '太平洋', '边缘海', [
    [[160.0, 50.0], [180.0, 50.0], [180.0, 67.0], [160.0, 67.0]],
    [[-180.0, 50.0], [-157.0, 50.0], [-157.0, 67.0], [-180.0, 67.0]],
  ]],
  ['菲律宾海', 'PHILIPPINE SEA', '太平洋', '边缘海', [[[128.0, 0.0], [150.5, 0.0], [150.5, 34.0], [128.0, 34.0]]]],
  ['印度尼西亚海', 'INDONESIAN SEAS', '太平洋', '边缘海', [[[95.0, -11.0], [141.0, -11.0], [141.0, 0.0], [95.0, 0.0]]]],
  ['安达曼海', 'ANDAMAN SEA', '印度洋', '边缘海', [[[92.0, 3.0], [100.0, 3.0], [100.0, 18.5], [92.0, 18.5]]]],
  ['孟加拉湾', 'BAY OF BENGAL', '印度洋', '边缘海', [[[80.0, 5.0], [95.5, 5.0], [95.5, 22.5], [88.0, 22.5], [80.0, 16.0]]]],
  ['亚丁湾', 'GULF OF ADEN', '印度洋', '边缘海', [[[42.5, 10.0], [51.5, 10.0], [51.5, 15.5], [42.5, 15.5]]]],
  ['红海', 'RED SEA', '印度洋', '边缘海', [[[31.5, 11.5], [44.5, 11.5], [44.5, 30.2], [31.5, 30.2]]]],
  ['波斯湾', 'PERSIAN GULF', '印度洋', '边缘海', [[[47.0, 23.0], [57.5, 23.0], [57.5, 31.0], [47.0, 31.0]]]],
  ['阿曼湾', 'GULF OF OMAN', '印度洋', '边缘海', [[[55.5, 22.0], [62.5, 22.0], [62.5, 27.0], [55.5, 27.0]]]],
  ['阿拉伯海', 'ARABIAN SEA', '印度洋', '边缘海', [[[50.0, 0.0], [78.0, 0.0], [78.0, 27.5], [50.0, 27.5]]]],
  ['黑海', 'BLACK SEA', '大西洋', '陆间海', [[[27.0, 40.5], [42.0, 40.5], [42.0, 47.5], [27.0, 47.5]]]],
  ['地中海', 'MEDITERRANEAN SEA', '大西洋', '陆间海', [[[-6.0, 30.0], [36.5, 30.0], [36.5, 46.0], [-6.0, 46.0]]]],
  ['波罗的海', 'BALTIC SEA', '大西洋', '陆间海', [[[9.0, 53.0], [31.0, 53.0], [31.0, 66.2], [9.0, 66.2]]]],
  ['北海', 'NORTH SEA', '大西洋', '边缘海', [[[-5.0, 50.5], [10.5, 50.5], [10.5, 62.0], [-5.0, 62.0]]]],
  ['挪威海', 'NORWEGIAN SEA', '大西洋', '边缘海', [[[-5.0, 62.0], [20.0, 62.0], [20.0, 71.5], [-5.0, 71.5]]]],
  ['哈德逊湾', 'HUDSON BAY', '大西洋', '边缘海', [[[-97.0, 50.0], [-76.0, 50.0], [-76.0, 65.5], [-97.0, 65.5]]]],
  ['几内亚湾', 'GULF OF GUINEA', '大西洋', '边缘海', [[[-8.0, -5.0], [9.5, -5.0], [9.5, 5.5], [-8.0, 5.5]]]],
  ['墨西哥湾', 'GULF OF MEXICO', '大西洋', '边缘海', [[[-97.5, 26.0], [-97.0, 29.0], [-93.0, 30.5], [-87.0, 30.5], [-83.5, 29.5], [-81.0, 25.5], [-82.5, 23.5], [-85.0, 21.0], [-87.5, 18.5], [-92.0, 18.0], [-96.0, 19.5], [-97.2, 23.0]]]],
  ['加勒比海', 'CARIBBEAN SEA', '大西洋', '边缘海', [[[-88.5, 18.2], [-87.0, 21.5], [-84.0, 22.0], [-80.0, 23.5], [-74.0, 20.5], [-68.0, 19.0], [-62.0, 18.5], [-58.0, 10.8], [-61.5, 10.0], [-70.0, 11.0], [-76.0, 10.5], [-80.0, 9.6], [-82.0, 9.5], [-84.0, 10.5], [-86.0, 13.0], [-88.0, 16.0]]]],
  ['里海', 'CASPIAN SEA', '内陆水体', '陆间湖', [[[46.5, 36.5], [54.5, 36.5], [54.5, 47.5], [46.5, 47.5]]]],
];
function namedSeaAt(lat, lon) {
  for (const [zh, en, ocean, kind, polys] of MARINE_AREAS) {
    for (const poly of polys) {
      if (pointInRing(lon, lat, poly)) return { zh, en, ocean, kind };
    }
  }
  return null;
}
function openOceanAt(lat, lon) {
  if (lat >= 66.5) return { zh: '北冰洋', en: 'ARCTIC OCEAN', ocean: '北冰洋', kind: '大洋' };
  if (lat <= -60) return { zh: '南大洋', en: 'SOUTHERN OCEAN', ocean: '南大洋', kind: '大洋' };
  // Indian Ocean basin: between Africa (20°E), Indonesia (120°E) and south Asia.
  if (lon >= 20 && lon <= 120) {
    if (lat < 30) return { zh: '印度洋', en: 'INDIAN OCEAN', ocean: '印度洋', kind: '大洋' };
    return { zh: '内陆水域', en: 'INLAND WATER', ocean: '内陆水体', kind: '水域' };
  }
  // Pacific basin east of the Americas: check a latitude-dependent coastline
  // boundary so the US east coast is never mistaken for the Pacific.
  const isPacific =
    lon >= 120 ||
    (lat >= 30 && lon <= -115) ||
    (lat >= 0 && lat < 15 && lon <= -77) ||
    (lat >= 15 && lat < 30 && lon <= -82) ||
    (lat >= -30 && lat < 0 && lon <= -70) ||
    (lat > -60 && lat < -30 && lon <= -68);
  if (isPacific) {
    return lat >= 0
      ? { zh: '北太平洋', en: 'NORTH PACIFIC OCEAN', ocean: '太平洋', kind: '大洋' }
      : { zh: '南太平洋', en: 'SOUTH PACIFIC OCEAN', ocean: '太平洋', kind: '大洋' };
  }
  return lat >= 0
    ? { zh: '北大西洋', en: 'NORTH ATLANTIC OCEAN', ocean: '大西洋', kind: '大洋' }
    : { zh: '南大西洋', en: 'SOUTH ATLANTIC OCEAN', ocean: '大西洋', kind: '大洋' };
}
function geoFromPoint(lat, lon, land) {
  // 1) Land: country polygons (Natural Earth 1:50m). A small neighbour probe
  //    resolves coastal grid rounding only when the land mask agrees it is land.
  const f = countryAt(lat, lon) || (land ? countryNear(lat, lon) : null);
  if (f) {
    return { kind: 'land', zh: f.zh, en: f.en, region: `${f.czh} · ${f.szh}`, continent: f.czh };
  }
  // 2) Named marginal seas and enclosed seas.
  const sea = namedSeaAt(lat, lon);
  if (sea) return { kind: sea.kind === '大洋' ? 'ocean' : 'sea', zh: sea.zh, en: sea.en, region: `${sea.ocean} · ${sea.kind}`, continent: sea.ocean };
  // 3) Open ocean basins, then remaining inland water.
  const ocean = openOceanAt(lat, lon);
  return { kind: ocean.kind === '大洋' ? 'ocean' : 'inland', zh: ocean.zh, en: ocean.en, region: `${ocean.ocean} · ${ocean.kind}`, continent: ocean.ocean };
}
function formatInTZ(now, tz) {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  } catch (err) {
    return '--:--';
  }
}
function offsetInTZ(now, tz) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(now);
    let raw = parts.find((p) => p.type === 'timeZoneName')?.value || 'GMT+0';
    if (raw === 'GMT') raw = 'GMT+0';
    return raw.replace('GMT', 'UTC').replace('-', '−').replace('+0', '+0');
  } catch (err) {
    return 'UTC+0';
  }
}
function fallbackTime(now, lon) {
  const off = clamp(Math.round(lon / 15), -12, 14);
  const d = new Date(now.getTime() + off * 3600 * 1000);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return { localTime: `${hh}:${mm}`, offsetLabel: `UTC${off >= 0 ? '+' : '−'}${Math.abs(off)}` };
}
function resolvePlace(lat, lon, now = new Date()) {
  const near = nearestCity(lat, lon);
  const land = isLandAt(lat, lon);
  const country = countryAt(lat, lon);
  const onLand = !!country || land;
  // Priority campuses: the OSM campus parcels have no name tag, so nearby tiles
  // cannot label them. Give the mapped school grounds their verified name here.
  for (const S of FOCUS_SCHOOLS) {
    if (haversineKm(lat, lon, S.lat, S.lon) <= (S.radiusKm || 0.9)) {
      const tz = S.tz || HOME_DISTRICT.tz;
      return {
        isCity: true, lat, lon, city: null,
        placeZh: S.name, placeEn: S.en, short: S.name,
        region: S.region, localTime: formatInTZ(now, tz),
        offsetLabel: offsetInTZ(now, tz),
        tz, isLand: true,
      };
    }
  }
  // The home coordinate is a named sub-city district. Give it its own label
  // whenever the crosshair is inside the district centre (not just at boot).
  const uf = urumqiDistrictAt(lat, lon);
  const isHome = !uf && haversineKm(lat, lon, HOME_DISTRICT.lat, HOME_DISTRICT.lon) <= 3.5;
  if (uf || isHome) {
    const meta = uf ? URUMQI_DISTRICTS.find((d) => d.name === uf.properties.name) : null;
    const zh = meta ? `乌鲁木齐 · ${meta.name}` : HOME_DISTRICT.zh;
    const en = meta ? meta.full : HOME_DISTRICT.en;
    return {
      isCity: true, lat, lon, city: null,
      placeZh: zh, placeEn: en, short: zh,
      region: HOME_DISTRICT.region, localTime: formatInTZ(now, HOME_DISTRICT.tz),
      offsetLabel: offsetInTZ(now, HOME_DISTRICT.tz),
      tz: HOME_DISTRICT.tz, isLand: true,
    };
  }
  // Exact city centre (within 25 km) is accepted even when the coarse mask
  // says "water" for a harbour city; beyond that we require land evidence so
  // open water a little off the coast is labelled by its sea, not by a city.
  if (near.city && near.distKm <= CITY_RADIUS_KM && (near.distKm <= 25 || onLand)) {
    const c = near.city;
    const isWuhan = c.zh === '武汉';
    const placeZh = isWuhan ? '武汉 · 东湖' : `${c.zh} · ${c.country}`;
    const placeEn = isWuhan ? 'WUHAN · EAST LAKE' : `${c.en} · ${c.countryEn}`.toUpperCase();
    return {
      isCity: true, isCapitalHint: undefined, lat, lon, city: c,
      placeZh, placeEn, short: isWuhan ? '武汉 · 东湖' : c.zh,
      region: `${c.country} · ${c.continent}`,
      localTime: formatInTZ(now, c.tz), offsetLabel: offsetInTZ(now, c.tz),
      tz: c.tz, isLand: true,
    };
  }
  const geo = geoFromPoint(lat, lon, land);
  const t = fallbackTime(now, lon);
  return {
    isCity: false, lat, lon, city: null,
    placeZh: geo.zh, placeEn: geo.en.toUpperCase(), short: geo.zh, region: geo.region,
    localTime: t.localTime, offsetLabel: t.offsetLabel, tz: null, isLand: geo.kind === 'land',
  };
}
function fmtLat(lat) { return `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}`; }
function fmtLon(lon) { return `${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`; }
function fmtDMS(lat, lon) {
  const part = (v, pos, neg) => {
    const a = Math.abs(v);
    let d = Math.floor(a);
    let m = Math.floor((a - d) * 60);
    let s = Math.round(((a - d) * 60 - m) * 60);
    if (s === 60) { s = 0; m += 1; }
    if (m === 60) { m = 0; d += 1; }
    return `${v >= 0 ? pos : neg}${String(d).padStart(2, '0')}°${String(m).padStart(2, '0')}′${String(s).padStart(2, '0')}″`;
  };
  return `${part(lat, 'N', 'S')} · ${part(lon, 'E', 'W')}`;
}
/* ------------------------------------------------------------------ UTM / MGRS (WGS 84, computed in the browser)
   Transverse Mercator on WGS 84; 100 km square lettering follows NGA MGRS
   (column sets cycle A-H / J-R / S-Z, rows alternate the A-V and F-E sets). */
const MGRS_COLS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MGRS_ROWS = 'ABCDEFGHJKLMNPQRSTUV';
const UTM_BANDS = 'CDEFGHJKLMNPQRSTUVWX';
function utmFromLatLon(lat, lon) {
  if (lat < -80 || lat > 84) {
    return { polar: true, zoneLabel: 'UPS', utm: 'UPS · 极区坐标', mgrs: 'UPS · 极区坐标', easting: 0, northing: 0 };
  }
  let zone = Math.floor((lon + 180) / 6) + 1;
  if (zone > 60) zone = 60;
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32;
  if (lat >= 72 && lat < 84) {
    if (lon >= 0 && lon < 9) zone = 31;
    else if (lon >= 9 && lon < 21) zone = 33;
    else if (lon >= 21 && lon < 33) zone = 35;
    else if (lon >= 33 && lon < 42) zone = 37;
  }
  const lon0 = ((zone - 1) * 6 - 180 + 3) * D2R;
  const phi = lat * D2R, lam = lon * D2R;
  const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f), ep2 = e2 / (1 - e2), k0 = 0.9996;
  const sinP = Math.sin(phi), cosP = Math.cos(phi), tanP = Math.tan(phi);
  const N = a / Math.sqrt(1 - e2 * sinP * sinP);
  const T = tanP * tanP, C = ep2 * cosP * cosP, A = cosP * (lam - lon0);
  const M = a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 * e2 * e2 / 256) * phi
    - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 * e2 * e2 / 1024) * Math.sin(2 * phi)
    + (15 * e2 * e2 / 256 + 45 * e2 * e2 * e2 / 1024) * Math.sin(4 * phi)
    - (35 * e2 * e2 * e2 / 3072) * Math.sin(6 * phi));
  const easting = k0 * N * (A + (1 - T + C) * A * A * A / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * Math.pow(A, 5) / 120) + 500000;
  let northing = k0 * (M + N * tanP * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4) / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * Math.pow(A, 6) / 720));
  if (lat < 0) northing += 10000000;
  const bandIdx = clamp(Math.floor((lat + 80) / 8), 0, 19);
  const band = UTM_BANDS[bandIdx];
  const zoneLabel = `${zone}${band}`;
  const colNum = Math.floor(easting / 100000);                       // 1..8
  const colLetter = MGRS_COLS[((zone - 1) % 3) * 8 + (colNum - 1)];
  const rowNum = Math.floor(northing / 100000) % 20;
  const rowLetter = MGRS_ROWS[(rowNum + (zone % 2 === 0 ? 5 : 0)) % 20];
  const e5 = String(Math.floor(easting) % 100000).padStart(5, '0');
  const n5 = String(Math.floor(northing) % 100000).padStart(5, '0');
  return {
    zone, band, zoneLabel, easting, northing,
    utm: `${zoneLabel} ${String(Math.floor(easting)).padStart(6, '0')}E ${String(Math.floor(northing)).padStart(7, '0')}N`,
    mgrs: `${zoneLabel} ${colLetter}${rowLetter} ${e5} ${n5}`,
  };
}
function latLonToLocalDir(lat, lon, target = new THREE.Vector3()) {
  const la = lat * D2R;
  const lo = lon * D2R;
  return target.set(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo));
}
function localDirToLatLon(v) {
  const y = clamp(v.y, -1, 1);
  return { lat: Math.asin(y) * R2D, lon: Math.atan2(-v.z, v.x) * R2D };
}
function quatForView(lat, lon, target = new THREE.Quaternion()) {
  // R = Rx(lat) · Ry(-90° - lon) brings this coordinate to the camera (+Z), north up.
  return target.setFromEuler(new THREE.Euler(lat * D2R, -Math.PI / 2 - lon * D2R, 0, 'XYZ'));
}

/* ------------------------------------------------------------------ application state */
const initialQuat = quatForView(INIT_LAT, INIT_LON);
let savedTheme = 'tech';
try {
  const st = localStorage.getItem('sitmap-theme');
  if (st === 'military' || st === 'tech') savedTheme = st;
} catch (err) { /* storage may be unavailable in privacy mode */ }
const state = {
  zoom: 1, targetZoom: 1,
  orientation: initialQuat.clone(),
  view: { lat: INIT_LAT, lon: INIT_LON },
  viewTween: null,
  picked: null,
  dragging: false,
  theme: savedTheme,
  brightness: 1,
};
let scene, camera, renderer, composer, bloomPass, lightsRef;
let pulseRefs = {};
let earthGroup, earthCore, atmosphere, projector; let gyroA, gyroB, hwMain;
let earthDetailObjs = {};
let holoDetail = null;
let realEarthMat = null;
let starfield = null;
let texRefs = {};
let marker = null;
let pickFx = null;
const materialRefs = {};
let initialized = false;
let lastFrameMs = performance.now();
let renderResizeTimer = 0;
let paintCount = 0;
let lastAxisKey = '';
let lastClockUpdate = 0;
let lastAxisQuatKey = '';
const axisInvQ = new THREE.Quaternion();
const axisDir = new THREE.Vector3();
const lastZoomUI = { range: '', zoom: '', axisAlt: '', rZoom: '', rAlt: '', pickSig: '' };
let raycaster, pointerNdc, pointerWorld;
let hoverDirty = false;

/* ------------------------------------------------------------------ UI utilities */
function setLoader(pct, msg) {
  if (dom.loaderBar) dom.loaderBar.style.width = `${clamp(pct, 0, 100)}%`;
  if (dom.loaderPct) dom.loaderPct.textContent = `${Math.round(clamp(pct, 0, 100))}%`;
  if (msg && dom.loaderMsg) dom.loaderMsg.textContent = msg;
}
function showFatal(message) {
  if (dom.loader) dom.loader.classList.add('done');
  if (dom.fatal) {
    dom.fatal.hidden = false;
    if (message && dom.fatalMsg) dom.fatalMsg.textContent = message;
  }
}
function formatClock(now) {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(now);
  } catch (e) { return now.toTimeString().slice(0, 8); }
}
function updateClock(force = false) {
  const now = new Date();
  if (force || now.getTime() - lastClockUpdate >= 500) {
    dom.clock.textContent = formatClock(now);
    lastClockUpdate = now.getTime();
    if (state.picked) {
      const p = resolvePlace(state.picked.lat, state.picked.lon, now);
      dom.rTime.textContent = `${p.offsetLabel} · ${p.localTime}`;
    }
  }
}
function updateZoomUI() {
  const z = state.zoom;
  const t = state.targetZoom;
  const pct = clamp((t - ZOOM_MIN) / (ZOOM_MAX - ZOOM_MIN), 0, 1) * 100;
  if (dom.zoomRange) {
    const tv = String(t);
    if (lastZoomUI.range !== tv) {
      lastZoomUI.range = tv;
      dom.zoomRange.value = tv;
      dom.zoomRange.style.setProperty('--fill', `${pct}%`);
    }
  }
  const zs = `${z.toFixed(2)}×`;
  if (dom.zoomVal && lastZoomUI.zoom !== zs) { lastZoomUI.zoom = zs; dom.zoomVal.textContent = zs; }
  const alt = `视距 ${Math.round(402 / z)} km`;
  if (dom.axisAlt && lastZoomUI.axisAlt !== alt) { lastZoomUI.axisAlt = alt; dom.axisAlt.textContent = alt; }
  const pickSig = state.picked ? `${state.picked.lat}|${state.picked.lon}` : '';
  if (lastZoomUI.pickSig !== pickSig) { lastZoomUI.pickSig = pickSig; lastZoomUI.rZoom = ''; lastZoomUI.rAlt = ''; }
  if (dom.rZoom && state.picked && lastZoomUI.rZoom !== zs) { lastZoomUI.rZoom = zs; dom.rZoom.textContent = zs; }
  const rAlt = `${Math.round(402 / z)} km`;
  if (dom.rAlt && state.picked && lastZoomUI.rAlt !== rAlt) { lastZoomUI.rAlt = rAlt; dom.rAlt.textContent = rAlt; }
}
function setZoom(value, smooth = true) {
  const z = clamp(value, ZOOM_MIN, ZOOM_MAX);
  state.targetZoom = z;
  if (!smooth) state.zoom = z;
  updateZoomUI();
  // Match the bloom canvas to the magnified view once the zoom settles.
  clearTimeout(renderResizeTimer);
  renderResizeTimer = setTimeout(() => applyStageResolution(state.stageScale || 1), 160);
}
function syncAxisHUD(now) {
  if (!earthGroup) return;
  const q = earthGroup.quaternion;
  const geoTag = `${GEO_FEATURES ? GEO_FEATURES.length : 0}:${typeof URUMQI_FEATURES !== 'undefined' && URUMQI_FEATURES ? URUMQI_FEATURES.length : 0}`;
  const qKey = `${q.x.toFixed(4)}|${q.y.toFixed(4)}|${q.z.toFixed(4)}|${q.w.toFixed(4)}|${geoTag}`;
  if (qKey === lastAxisQuatKey) return;
  lastAxisQuatKey = qKey;
  axisInvQ.copy(q).invert();
  axisDir.set(0, 0, 1).applyQuaternion(axisInvQ);
  const g = localDirToLatLon(axisDir);
  const latR = g.lat.toFixed(2);
  const lonR = g.lon.toFixed(2);
  const place = resolvePlace(g.lat, g.lon, now);
  const key = `${latR}|${lonR}|${place.short}`;
  if (key !== lastAxisKey) {
    lastAxisKey = key;
    dom.axisLat.textContent = fmtLat(g.lat);
    dom.axisLon.textContent = fmtLon(g.lon);
    dom.axisPlace.textContent = place.short;
  }
}

/* ------------------------------------------------------------------ marker */
function makeMarkerTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 160;
  const x = c.getContext('2d');
  x.clearRect(0, 0, 160, 160);
  x.translate(80, 80);
  x.shadowColor = 'rgba(255,170,70,0.95)';
  x.shadowBlur = 14;
  x.strokeStyle = 'rgba(255,220,165,1)';
  x.lineWidth = 3;
  x.beginPath(); x.arc(0, 0, 27, 0, Math.PI * 2); x.stroke();
  x.shadowBlur = 0;
  x.strokeStyle = 'rgba(255,186,92,0.9)';
  x.lineWidth = 2;
  // four outward / inward ticks
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    x.beginPath();
    x.moveTo(Math.cos(a) * 31, Math.sin(a) * 31);
    x.lineTo(Math.cos(a) * 45, Math.sin(a) * 45);
    x.stroke();
    x.beginPath();
    x.moveTo(Math.cos(a + Math.PI / 4) * 36, Math.sin(a + Math.PI / 4) * 36);
    x.lineTo(Math.cos(a + Math.PI / 4) * 42, Math.sin(a + Math.PI / 4) * 42);
    x.stroke();
  }
  x.fillStyle = 'rgba(255,210,140,1)';
  x.shadowColor = 'rgba(255,170,70,1)';
  x.shadowBlur = 16;
  x.beginPath(); x.arc(0, 0, 7, 0, Math.PI * 2); x.fill();
  x.shadowBlur = 0;
  x.fillStyle = '#fff4df';
  x.beginPath(); x.arc(0, 0, 3, 0, Math.PI * 2); x.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
function setupMarker() {
  const tex = makeMarkerTexture();
  const mat = new THREE.SpriteMaterial({
    map: tex, color: 0xffffff, transparent: true, depthTest: true, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false,
  });
  marker = new THREE.Sprite(mat);
  marker.scale.setScalar(0.155);
  marker.visible = false;
  marker.renderOrder = 4;
  earthCore.add(marker);

  // Pick confirmation FX: sonar rings + a rising locator beam, parented to a
  // tangent frame on the globe so it rotates with the selected coordinate.
  const group = new THREE.Group();
  group.visible = false;
  earthCore.add(group);
  const ringGeo = new THREE.RingGeometry(0.86, 1.0, 96);
  const rings = [];
  for (let i = 0; i < 3; i++) {
    const rm = new THREE.MeshBasicMaterial({
      color: i === 2 ? 0x6fe2ff : 0xffc46b,
      transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, rm);
    ring.renderOrder = 5;
    ring.scale.setScalar(0.001);
    group.add(ring);
    rings.push(ring);
  }
  // steady lock ring: a constant visual anchor for the selected point
  const steadyMat = new THREE.MeshBasicMaterial({
    color: 0xffc46b, transparent: true, opacity: 0, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
  });
  const steady = new THREE.Mesh(ringGeo, steadyMat);
  steady.renderOrder = 4;
  steady.scale.setScalar(0.13);
  group.add(steady);
  // A vertical locator pillar lives in world space (straight screen-up), so
  // it stays readable even for points at the centre of the visible disc.
  const beamGeo = new THREE.CylinderGeometry(0.0042, 0.010, 1, 7, 1, true);
  beamGeo.translate(0, 0.5, 0);       // +Y up, y in [0, 1]
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffd18a, transparent: true, opacity: 0, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.renderOrder = 5;
  beam.scale.y = 0.0001;
  const tipMat = new THREE.MeshBasicMaterial({
    color: 0xffedc9, transparent: true, opacity: 0, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.016, 14, 10), tipMat);
  tip.renderOrder = 6;
  const beamRoot = new THREE.Group();
  beamRoot.visible = false;
  scene.add(beamRoot);
  beamRoot.add(beam);
  beamRoot.add(tip);
  pickFx = {
    group, rings, steady, steadyMat, beamRoot, beam, beamMat, tip, tipMat,
    active: false, t0: 0, worldDir: new THREE.Vector3(),
  };
}
function showPick(lat, lon, now = new Date(), override = null) {
  const p = resolvePlace(lat, lon, now);
  if (override) {
    if (override.zh) p.placeZh = override.zh;
    if (override.en) p.placeEn = override.en;
    if (override.region) p.region = override.region;
  }
  state.picked = { lat, lon, kind: override && override.kind ? override.kind : null };
  lastPickArgs = { lat, lon, override };
  if (marker) {
    const dir = latLonToLocalDir(lat, lon, new THREE.Vector3()).normalize();
    marker.position.copy(dir).multiplyScalar(1.018);
    marker.visible = true;
    if (pickFx) {
      pickFx.group.position.copy(dir).multiplyScalar(1.010);
      pickFx.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      pickFx.group.visible = true;
      pickFx.active = true;
      pickFx.t0 = performance.now() / 1000;
      pickFx.rings.forEach((r) => { r.scale.setScalar(0.001); r.material.opacity = 0; r.rotation.z = 0; });
      pickFx.steadyMat.opacity = 0;
      pickFx.beamRoot.visible = false;
      pickFx.beam.scale.y = 0.0001;
      pickFx.beamMat.opacity = 0;
      pickFx.tip.position.y = 0;
      pickFx.tipMat.opacity = 0;
    }
  }
  dom.rPlace.textContent = p.placeZh;
  dom.rPlaceLatin.textContent = p.placeEn;
  dom.rLat.textContent = fmtLat(lat);
  dom.rLon.textContent = fmtLon(lon);
  const u = utmFromLatLon(lat, lon);
  if (dom.rUtm) dom.rUtm.textContent = u.utm;
  if (dom.rMgrs) dom.rMgrs.textContent = u.mgrs;
  dom.rDms.textContent = fmtDMS(lat, lon);
  dom.rRegion.textContent = p.region;
  dom.rTime.textContent = `${p.offsetLabel} · ${p.localTime}`;
  dom.rAlt.textContent = `${Math.round(402 / state.zoom)} km`;
  dom.rZoom.textContent = `${state.zoom.toFixed(2)}×`;
  dom.readEmpty.hidden = true;
  dom.readData.hidden = false;
  dom.readout.classList.add('has-pick');
  dom.readout.classList.remove('pick-flash');
  void dom.readout.offsetWidth;
  dom.readout.classList.add('pick-flash');
  sfx.pick();
}
function clearPick(silent = false) {
  const had = !!state.picked;
  state.picked = null;
  lastPickArgs = null;
  if (marker) marker.visible = false;
  if (pickFx) { pickFx.active = false; pickFx.group.visible = false; if (pickFx.beamRoot) pickFx.beamRoot.visible = false; }
  dom.readData.hidden = true;
  dom.readEmpty.hidden = false;
  dom.readout.classList.remove('has-pick');
  dom.readout.classList.remove('pick-flash');
  if (had && !silent) sfx.clear();
}
let lastPickArgs = null;
function refreshPickGeoLabels() {
  if (!state.picked || !lastPickArgs) return;
  const { lat, lon, override } = lastPickArgs;
  const p = resolvePlace(lat, lon, new Date());
  if (override) {
    if (override.zh) p.placeZh = override.zh;
    if (override.en) p.placeEn = override.en;
    if (override.region) p.region = override.region;
  }
  dom.rPlace.textContent = p.placeZh;
  dom.rPlaceLatin.textContent = p.placeEn;
  dom.rRegion.textContent = p.region;
  dom.rTime.textContent = `${p.offsetLabel} · ${p.localTime}`;
}

/* ------------------------------------------------------------------ background music */
const BGM_TRACKS = [
  { title: 'Hype Boy · 250 Remix', short: 'Hype Boy', src: './assets/audio/bgm_hype_boy_250_remix.m4a?v=1', gain: 0.42 },
  { title: 'Hurt · 250 Remix', short: 'Hurt', src: './assets/audio/bgm_hurt_250_remix.m4a?v=1', gain: 0.62 },
  { title: 'Cookie · FRNK Remix', short: 'Cookie', src: './assets/audio/bgm_cookie_frnk_remix.m4a?v=1', gain: 0.55 },
];
class Ambience {
  constructor() {
    this.running = false;
    this.tracks = BGM_TRACKS;
    this.index = 0;
    this.level = this.tracks[0].gain;
    this.pauseTimer = null;
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.loop = false;
    // Plain HTMLAudioElement transport only. Mobile Safari / WeChat WebViews can
    // reject or silence remote media routed through createMediaElementSource /
    // AudioContext, especially for cross-origin AAC; the element itself is reliable.
    // iOS inline attributes also keep playback from being hijacked by the video UI.
    this.audio.setAttribute('playsinline', '');
    this.audio.setAttribute('webkit-playsinline', '');
    this.audio.volume = 0;
    this.audio.src = this.tracks[0].src;
    this.audio.addEventListener('ended', () => { this.playNext(); });
    this.audio.addEventListener('error', () => {
      if (!this.running) return;
      this.running = false;
      this.audio.volume = 0;
      window.dispatchEvent(new CustomEvent('bgm-track', { detail: { error: true, title: this.currentTrack().title, short: this.currentTrack().short, playing: false } }));
    });
  }
  currentTrack() {
    return this.tracks[this.index];
  }
  selectTrack(index, announce = false, playing = this.running) {
    this.index = (index + this.tracks.length) % this.tracks.length;
    const track = this.currentTrack();
    this.level = track.gain;
    this.audio.src = track.src;
    this.audio.load();
    // Selecting a track while music is off stays silent until start() is called.
    this.audio.volume = this.running ? track.gain : 0;
    if (announce) {
      window.dispatchEvent(new CustomEvent('bgm-track', { detail: { title: track.title, short: track.short, index: this.index, total: this.tracks.length, playing } }));
    }
  }
  _resumePlayback() {
    // Must be reached synchronously from the click / key gesture. Calling play()
    // before any await keeps iOS Safari and Android WebView user activation intact.
    this.audio.volume = this.level;
    let p;
    try {
      p = this.audio.play();
    } catch (err) {
      this.running = false;
      this.audio.volume = 0;
      return Promise.reject(err);
    }
    return Promise.resolve(p).then(() => {
      this.running = true;
      return true;
    }, (err) => {
      this.running = false;
      this.audio.volume = 0;
      throw err;
    });
  }
  playNext() {
    if (!this.running) return;
    this.selectTrack(this.index + 1, true, true);
    this._resumePlayback().catch((err) => {
      console.warn('background music next track failed', err);
      window.dispatchEvent(new CustomEvent('bgm-track', { detail: { error: true, title: this.currentTrack().title, short: this.currentTrack().short, playing: false } }));
    });
  }
  async step(dir) {
    // Manual previous / next: keep the current play/pause state. When playing, the
    // new track starts immediately; when paused or off, just select it for the next play.
    const wasRunning = this.running;
    this.selectTrack(this.index + dir, true, wasRunning);
    if (wasRunning) {
      try {
        await this._resumePlayback();
      } catch (err) {
        console.warn('background music switch failed', err);
        throw err;
      }
    }
    return wasRunning;
  }
  async start() {
    clearTimeout(this.pauseTimer);
    this.running = true;
    return this._resumePlayback();
  }
  stop() {
    this.running = false;
    this.audio.volume = 0;
    clearTimeout(this.pauseTimer);
    // A short beat lets rapid on/off taps cancel cleanly without cutting the sound.
    this.pauseTimer = setTimeout(() => { if (!this.running) this.audio.pause(); }, 60);
  }
  async toggle() {
    if (this.running) { this.stop(); return false; }
    await this.start(); return true;
  }
  meter() { return 0; }
}
const ambience = new Ambience();

/* ------------------------------------------------------------------ UI cue sounds */
class CueSfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.lastCue = null;
    this.lastAt = 0;
    this.count = 0;
  }
  _ensure() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!this.ctx) {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.85;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      const p = this.ctx.resume();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
    return this.ctx;
  }
  _tone(ctx, type, f0, f1, when, dur, vol, echo = false) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, when);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), when + dur * 0.55);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(vol, when + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g);
    g.connect(this.master);
    if (echo) {
      const dly = ctx.createDelay(0.6);
      dly.delayTime.value = 0.17;
      const dg = ctx.createGain();
      dg.gain.value = 0.28;
      g.connect(dly); dly.connect(dg); dg.connect(this.master);
    }
    o.start(when);
    o.stop(when + dur + 0.06);
  }
  _tick(ctx, when, freq, vol) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * 0.04));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = 1.1;
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(bp); bp.connect(g); g.connect(this.master);
    src.start(when);
  }
  pick() {
    const ctx = this._ensure();
    this.lastCue = 'pick';
    this.lastAt = performance.now();
    this.count += 1;
    if (!ctx || this.master.muted) return;
    const t = ctx.currentTime + 0.012;
    // crisp tick · rising confirm chirp · two-note sonar lock with a short echo
    this._tick(ctx, t, 2400, 0.18);
    this._tone(ctx, 'sine', 1046.5, 1567.98, t + 0.012, 0.22, 0.08, false);
    this._tone(ctx, 'triangle', 783.99, 783.99, t + 0.055, 0.58, 0.062, true);
    this._tone(ctx, 'sine', 1174.66, 1174.66, t + 0.10, 0.48, 0.042, true);
    this._tone(ctx, 'sine', 1567.98, 1567.98, t + 0.155, 0.36, 0.024, false);
  }
  clear() {
    const ctx = this._ensure();
    this.lastCue = 'clear';
    this.lastAt = performance.now();
    this.count += 1;
    if (!ctx || this.master.muted) return;
    const t = ctx.currentTime + 0.012;
    this._tone(ctx, 'sine', 880, 659.25, t, 0.24, 0.048, false);
    this._tone(ctx, 'triangle', 440, 329.63, t + 0.055, 0.4, 0.036, false);
  }
  search() {
    const ctx = this._ensure();
    this.lastCue = 'search';
    this.lastAt = performance.now();
    this.count += 1;
    if (!ctx || this.master.muted) return;
    const t = ctx.currentTime + 0.012;
    // short locating blip before the destination fly-in
    this._tone(ctx, 'sine', 740, 880, t, 0.16, 0.042, false);
    this._tone(ctx, 'triangle', 1108.73, 1318.51, t + 0.075, 0.26, 0.034, true);
  }
  captureCue(kind) {
    const ctx = this._ensure();
    this.lastCue = 'capture:' + kind;
    this.lastAt = performance.now();
    this.count += 1;
    if (!ctx || this.master.muted) return;
    const t = ctx.currentTime + 0.012;
    if (kind === 'boot') {
      this._tick(ctx, t, 3000, 0.09);
      [523.25, 783.99, 1046.5].forEach((f, i) => this._tone(ctx, 'sine', f, f, t + i * 0.09, 0.22, 0.04, false));
      this._tone(ctx, 'sawtooth', 110, 220, t, 0.55, 0.018, false);
    } else if (kind === 'scan') {
      for (let i = 0; i < 4; i++) this._tone(ctx, 'triangle', 1318.5, 1318.5, t + i * 0.085, 0.08, 0.032, false);
    } else if (kind === 'tick') {
      this._tick(ctx, t, 2600, 0.07);
      this._tone(ctx, 'sine', 1318.5, 1318.5, t, 0.1, 0.022, false);
    } else if (kind === 'detect') {
      this._tick(ctx, t, 2200, 0.14);
      this._tone(ctx, 'triangle', 880, 880, t, 0.12, 0.04, false);
      this._tone(ctx, 'triangle', 1108.7, 1108.7, t + 0.11, 0.16, 0.04, true);
      this._tone(ctx, 'sine', 1760, 1760, t + 0.2, 0.3, 0.03, true);
    } else if (kind === 'lock') {
      this._tick(ctx, t, 1800, 0.22);
      this._tone(ctx, 'sine', 220, 110, t, 0.65, 0.10, false);
      this._tone(ctx, 'triangle', 174.6, 174.6, t + 0.02, 0.9, 0.045, true);
      this._tone(ctx, 'sine', 1567.98, 1567.98, t + 0.04, 0.5, 0.055, true);
      this._tone(ctx, 'sine', 2093, 2093, t + 0.1, 0.6, 0.036, true);
      this._tone(ctx, 'triangle', 1046.5, 1046.5, t + 0.3, 0.5, 0.035, true);
    } else if (kind === 'handoff') {
      this._tone(ctx, 'sine', 659.25, 659.25, t, 0.3, 0.045, true);
      this._tone(ctx, 'sine', 987.77, 987.77, t + 0.14, 0.4, 0.04, true);
      this._tone(ctx, 'sine', 1318.51, 1318.51, t + 0.28, 0.55, 0.036, true);
    }
  }
}
const sfx = new CueSfx();

/* ------------------------------------------------------------------ female briefing: 中文 (default) + English */
const BRIEF_TAG = {
  zh: '中文女声 · 英文字幕',
  en: '英文女声 · 中文字幕',
};
const BRIEF_CLIPS = [
  {
    id: 'vo_01_intro', meta: '开屏简报 · 01 / 05',
    en: 'Welcome, player. You have entered Earth Online: a live, three dimensional holographic world map. Your spawn point is Tianshan District, Urumqi — forty three point seven nine degrees north, eighty seven point six three degrees east. Server online. Enjoy the journey.',
    zh: '欢迎登录地球 Online。您已进入一张实时三维全息世界地图。您的初始登录点：乌鲁木齐天山区，北纬 43.79°，东经 87.63°。服务器在线，祝您旅途愉快。',
  },
  {
    id: 'vo_02_drag', meta: '开屏简报 · 02 / 05',
    en: 'Drag to turn the world. Every continent belongs to the same server — and every coordinate is yours to discover.',
    zh: '拖动即可旋转世界。所有大陆都在同一个服务器里，每一处坐标都等你探索。',
  },
  {
    id: 'vo_03_zoom', meta: '开屏简报 · 03 / 05',
    en: 'Scroll, pinch, or use the zoom controls to change your view. Move closer for a more detailed look at the map.',
    zh: '滚动、双指开合，或使用下方的缩放控件调整视野；靠近一点，地图细节会更清晰。',
  },
  {
    id: 'vo_04_pick', meta: '开屏简报 · 04 / 05',
    en: 'Location selected. Latitude, longitude, U T M, and M G R S grid reference are now available in your coordinate readout.',
    zh: '地点已选择。经纬度、UTM 通用横轴墨卡托坐标与 MGRS 军用方格坐标，现已显示在右侧读数中。',
  },
  {
    id: 'vo_05_finale', meta: '开屏简报 · 05 / 05',
    en: 'Coordinates locked. Continue exploring the map, or return to Tianshan District to reset your spawn point. Earth Online will be here when you return. See you online.',
    zh: '坐标已锁定。您可以继续探索地图，或返回天山区重置登录点。地球 Online 一直在线，我们回头见。',
  },
];
class Briefing {
  constructor() {
    this.clips = BRIEF_CLIPS;
    this.index = -1;
    this.playing = false;
    this.started = false;
    this.finished = false;
    this.failed = false;
    this.autoStarted = false;
    this.hideTimer = null;
    let storedLang = null;
    try { storedLang = localStorage.getItem('earth-online-voice-lang'); } catch (err) { /* private mode */ }
    // Opening brief defaults to the English female voice; Chinese stays available via the 中文 / EN switch.
    this.lang = storedLang === 'zh' ? 'zh' : 'en';
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.volume = 0.92;
    this.audio.addEventListener('ended', () => {
      if (!this.playing) return;
      if (this.index < this.clips.length - 1) {
        this.index += 1;
        this._playCurrent();
      } else {
        this._finish();
      }
    });
    this.audio.addEventListener('error', () => {
      if (this.started && !this.finished) this._fail();
    });
    this._applyLangUI();
    this._refresh();
  }
  _applyLangUI() {
    document.body.dataset.lang = this.lang;
    if (dom.langOpts) {
      dom.langOpts.forEach((btn) => {
        const on = btn.dataset.lang === this.lang;
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    if (dom.capTag) dom.capTag.textContent = BRIEF_TAG[this.lang];
    if (dom.voiceBtn) {
      dom.voiceBtn.title = this.lang === 'zh'
        ? '播放 / 暂停中文女声开屏简报（首次点击或拖动地球时自动开始）'
        : '播放 / 暂停英文女声开屏简报（首次点击或拖动地球时自动开始）';
    }
  }
  setLanguage(lang) {
    if (lang !== 'zh' && lang !== 'en') return this.lang;
    if (lang === this.lang) return this.lang;
    if (this.hideTimer) { clearTimeout(this.hideTimer); this.hideTimer = null; }
    this.audio.pause();
    this.lang = lang;
    try { localStorage.setItem('earth-online-voice-lang', lang); } catch (err) { /* ignore */ }
    this._applyLangUI();
    // Switching language is an explicit gesture: reset and play the new language from clip 1.
    this.failed = false;
    if (dom.voiceBtn) dom.voiceBtn.disabled = false;
    this.index = -1;
    this.started = false;
    this.finished = false;
    this.playing = false;
    this.autoStarted = true;
    this.start(0);
    return this.lang;
  }
  _refresh() {
    if (!dom.voiceBtn) return;
    dom.voiceBtn.classList.toggle('on', this.playing);
    dom.voiceBtn.classList.toggle('paused', this.started && !this.finished && !this.playing && !this.failed);
    dom.voiceBtn.setAttribute('aria-pressed', this.playing ? 'true' : 'false');
    if (this.failed) {
      dom.voiceBtn.disabled = true;
      dom.voiceLabel.textContent = '语音不可用';
    } else if (this.playing) dom.voiceLabel.textContent = '暂停简报';
    else if (this.finished) dom.voiceLabel.textContent = '重播简报';
    else if (this.started) dom.voiceLabel.textContent = '继续简报';
    else dom.voiceLabel.textContent = this.lang === 'zh' ? '中文女声' : '英文女声';
  }
  _fail() {
    this.playing = false;
    this.started = false;
    this.finished = false;
    this.failed = true;
    document.body.classList.remove('vo-on');
    if (dom.captions) dom.captions.setAttribute('aria-hidden', 'true');
    this._refresh();
  }
  _standby() {
    // autoplay was blocked or interrupted — fall back to the idle button instead of disabling it
    this.playing = false;
    this.started = false;
    this.finished = false;
    document.body.classList.remove('vo-on');
    if (dom.captions) dom.captions.setAttribute('aria-hidden', 'true');
    this._refresh();
  }
  _hideCaptions() {
    document.body.classList.remove('vo-on');
    if (dom.captions) dom.captions.setAttribute('aria-hidden', 'true');
  }
  _playCurrent() {
    const c = this.clips[this.index];
    if (dom.capMeta) dom.capMeta.textContent = c.meta;
    if (dom.capTag) dom.capTag.textContent = BRIEF_TAG[this.lang];
    if (dom.capEn) dom.capEn.textContent = c.en;
    if (dom.capZh) dom.capZh.textContent = c.zh;
    if (dom.capBar) dom.capBar.style.width = '0%';
    if (dom.captions) dom.captions.setAttribute('aria-hidden', 'false');
    document.body.classList.add('vo-on');
    const base = this.lang === 'zh' ? './assets/audio/zh/' : './assets/audio/';
    this.audio.src = `${base}${c.id}.mp3?v=6`;
    this.audio.load();
    this.playing = true;
    this._refresh();
    const p = this.audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch((err) => {
        console.warn('[briefing] play failed:', err && err.message);
        if (this.playing) this._standby();
      });
    }
  }
  ensureAutoStart() {
    if (this.failed || this.autoStarted || this.started || document.body.classList.contains('capture-on')) return;
    this.autoStarted = true;
    this.start(0);
  }
  start(index = 0) {
    if (this.failed) return;
    if (this.hideTimer) { clearTimeout(this.hideTimer); this.hideTimer = null; }
    this.index = clamp(index, 0, this.clips.length - 1);
    this.started = true;
    this.finished = false;
    this.playing = true;
    this._playCurrent();
  }
  toggle() {
    if (this.failed) return;
    if (this.playing) {
      this.audio.pause();
      this.playing = false;
      this._refresh();
      return;
    }
    if (this.finished || !this.started) {
      this.start(0);
      return;
    }
    this.playing = true;
    this._refresh();
    const p = this.audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch((err) => {
        console.warn('[briefing] resume failed:', err && err.message);
        if (this.playing) this._standby();
      });
    }
  }
  _finish() {
    this.playing = false;
    this.finished = true;
    this._refresh();
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => {
      this.hideTimer = null;
      if (!this.playing) this._hideCaptions();
    }, 2800);
  }
  skip() {
    if (!this.started || this.finished) return;
    if (this.hideTimer) { clearTimeout(this.hideTimer); this.hideTimer = null; }
    this.audio.pause();
    try { this.audio.currentTime = 0; } catch (err) { /* ignore */ }
    this.playing = false;
    this.finished = true;
    this.autoStarted = true;
    if (dom.capBar) dom.capBar.style.width = '0%';
    this._hideCaptions();
    this._refresh();
  }
  tick() {
    if (!this.playing || !dom.capBar) return;
    const d = this.audio.duration;
    if (Number.isFinite(d) && d > 0) {
      dom.capBar.style.width = `${clamp(this.audio.currentTime / d, 0, 1) * 100}%`;
    }
  }
}
const briefing = new Briefing();

/* ------------------------------------------------------------------ input */
const pointers = new Map();
let dragState = null;
let pinchState = null;

function eventToStage(e) {
  const r = dom.gl.getBoundingClientRect();
  return {
    x: ((e.clientX - r.left) / r.width) * W,
    y: ((e.clientY - r.top) / r.height) * H,
  };
}
function eventToNdc(e) {
  const p = eventToStage(e);
  pointerNdc.set((p.x / W) * 2 - 1, -((p.y / H) * 2 - 1));
  return pointerNdc;
}
function raycasterForEvent(e) {
  raycaster.setFromCamera(eventToNdc(e), camera);
  return raycaster;
}
function pickAtEvent(e) {
  if (!earthCore) return;
  const hits = raycasterForEvent(e).intersectObject(earthCore, true);
  if (hits.length === 0) return;
  const hit = hits[0];
  const local = earthCore.worldToLocal(hit.point.clone());
  local.normalize();
  const g = localDirToLatLon(local);
  showPick(g.lat, g.lon);
}
function hoverAtEvent(e) {
  if (!earthCore || !dom.gl) return;
  const hits = raycasterForEvent(e).intersectObject(earthCore, true);
  dom.gl.classList.toggle('hovering', hits.length > 0 || state.dragging);
}
function wrapLon(lon) {
  return ((lon + 540) % 360) - 180;
}
function applyViewOrientation() {
  quatForView(state.view.lat, state.view.lon, state.orientation);
}
function rotateView(dxStage, dyStage) {
  // Center-view model: horizontal drag spins longitude, vertical drag tilts
  // latitude. Roll is never introduced, so north stays up and the globe
  // never tumbles away from where the operator put it.
  const degPerPx = (180 / Math.PI) / (BASE_R * Math.max(0.75, state.zoom)) * 0.72;
  state.view.lon = wrapLon(state.view.lon - dxStage * degPerPx);
  state.view.lat = clamp(state.view.lat + dyStage * degPerPx * 0.82, -75, 75);
  state.viewTween = null;
  applyViewOrientation();
}
function startViewTween(toLat, toLon, dur = 0.24, onDone = null) {
  const fromLat = state.view.lat;
  const fromLon = state.view.lon;
  const dLon = wrapLon(toLon - fromLon);
  const dLat = toLat - fromLat;
  if (Math.abs(dLon) < 0.001 && Math.abs(dLat) < 0.001) {
    state.viewTween = null;
    if (onDone) onDone();
    return;
  }
  state.viewTween = {
    fromLat, fromLon, dLon, dLat,
    toLat, toLon: wrapLon(toLon),
    t: 0, dur: Math.max(0.08, dur), onDone,
  };
}
function rotateByStep(dLon, dLat) {
  const toLat = clamp(state.view.lat + dLat, -75, 75);
  const toLon = state.view.lon + dLon;
  startViewTween(toLat, toLon, 0.24);
}
function onPointerDown(e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (!initialized) return;
  briefing.ensureAutoStart();
  dom.gl.focus({ preventScroll: true });
  try { dom.gl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  state.viewTween = null;
  if (pointers.size === 1) {
    dragState = { id: e.pointerId, startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false };
    state.dragging = true;
    dom.gl.classList.add('dragging');
  } else if (pointers.size === 2) {
    const pts = [...pointers.values()];
    pinchState = {
      dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
      zoom0: state.targetZoom,
    };
    dragState = null;
  }
}
function onPointerMove(e) {
  if (pointers.has(e.pointerId)) {
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinchState && pointers.size === 2) {
      const pts = [...pointers.values()];
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      setZoom(pinchState.zoom0 * (d / pinchState.dist));
      return;
    }
    if (dragState && dragState.id === e.pointerId) {
      const rect = dom.gl.getBoundingClientRect();
      const sx = W / rect.width;
      const sy = H / rect.height;
      if (!dragState.moved && Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY) > 4) {
        dragState.moved = true;
      }
      if (dragState.moved) {
        const dx = (e.clientX - dragState.lastX) * sx;
        const dy = (e.clientY - dragState.lastY) * sy;
        rotateView(dx, dy);
      }
      dragState.lastX = e.clientX;
      dragState.lastY = e.clientY;
      return;
    }
    return;
  }
  hoverDirty = { clientX: e.clientX, clientY: e.clientY };
}
function endPointer(e, cancelled) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  try { dom.gl.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  if (pointers.size < 2) pinchState = null;
  if (dragState && dragState.id === e.pointerId) {
    const wasMoved = dragState.moved;
    dragState = null;
    if (pointers.size === 0) {
      state.dragging = false;
      dom.gl.classList.remove('dragging');
      if (!wasMoved && !cancelled) pickAtEvent(e);
    }
  }
  if (pointers.size === 1) {
    const [id, p] = [...pointers.entries()][0];
    dragState = { id, startX: p.x, startY: p.y, lastX: p.x, lastY: p.y, moved: true };
  }
}
function bindInput() {
  const gl = dom.gl;
  gl.addEventListener('pointerdown', onPointerDown);
  gl.addEventListener('pointermove', onPointerMove);
  gl.addEventListener('pointerup', (e) => endPointer(e, false));
  gl.addEventListener('pointercancel', (e) => endPointer(e, true));
  gl.addEventListener('pointerleave', () => {
    if (!state.dragging) gl.classList.remove('hovering');
  });
  gl.addEventListener('wheel', (e) => {
    e.preventDefault();
    briefing.ensureAutoStart();
    const unit = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? H : 1);
    const delta = e.deltaY * unit;
    setZoom(state.targetZoom * Math.exp(-delta * 0.00075));
  }, { passive: false });
  gl.addEventListener('dblclick', () => resetToHome());
  gl.addEventListener('keydown', (e) => {
    if (e.key === '+' || e.key === '=') { e.preventDefault(); briefing.ensureAutoStart(); setZoom(state.targetZoom + ZOOM_STEP); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); briefing.ensureAutoStart(); setZoom(state.targetZoom - ZOOM_STEP); }
    else if (e.key === '0' || e.key === 'Escape') { e.preventDefault(); briefing.ensureAutoStart(); resetToHome(); }
  });
  window.addEventListener('blur', () => {
    pointers.clear(); pinchState = null; dragState = null; state.dragging = false;
    dom.gl.classList.remove('dragging');
  });
}

/* ------------------------------------------------------------------ theme + brightness */
function updateBrightnessUI() {
  const b = state.brightness;
  const pct = clamp((b - BRIGHT_MIN) / (BRIGHT_MAX - BRIGHT_MIN), 0, 1) * 100;
  if (dom.brightRange) {
    dom.brightRange.value = String(b);
    dom.brightRange.style.setProperty('--fill', `${pct}%`);
  }
  if (dom.brightVal) dom.brightVal.textContent = `${Math.round(b * 100)}%`;
}
function applyBrightness(value) {
  const v = Number(value);
  state.brightness = clamp(Number.isFinite(v) ? v : 1, BRIGHT_MIN, BRIGHT_MAX);
  if (renderer) renderer.toneMappingExposure = BASE_EXPOSURE * state.brightness;
  updateBrightnessUI();
  return state.brightness;
}
function changeBrightness(delta) {
  return applyBrightness(Math.round((state.brightness + delta) * 100) / 100);
}
function makeRealEarthMaterial() {
  const day = texRefs.day, night = texRefs.night, water = texRefs.water;
  if (!day || !night || !water) return null;
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  [day, night, water].forEach((tex) => {
    tex.anisotropy = maxAniso;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
  });
  day.colorSpace = THREE.SRGBColorSpace;
  night.colorSpace = THREE.SRGBColorSpace;
  water.colorSpace = THREE.NoColorSpace;
  return new THREE.ShaderMaterial({
    name: 'M_RealEarth',
    uniforms: {
      uDay: { value: day },
      uNight: { value: night },
      uWater: { value: water },
      uSunDir: { value: new THREE.Vector3(-0.58, 0.30, 0.76).normalize() },
      uAmbient: { value: 0.18 },
      uSunGain: { value: 1.05 },
      uNightGain: { value: 2.6 },
      // no sun-glint highlight: keeps the real-Earth surface free of a screen-fixed hot spot
      uSpec: { value: 0.0 },
      uRimColor: { value: new THREE.Color('#8fd9ff') },
      uRimGain: { value: 0.32 },
    },
    vertexShader: [
      'varying vec2 vUv;',
      'varying vec3 vN;',
      'varying vec3 vWorld;',
      'void main() {',
      '  vUv = uv;',
      '  vec4 wp = modelMatrix * vec4(position, 1.0);',
      '  vWorld = wp.xyz;',
      '  vN = normalize(mat3(modelMatrix) * normal);',
      '  gl_Position = projectionMatrix * viewMatrix * wp;',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform sampler2D uDay;',
      'uniform sampler2D uNight;',
      'uniform sampler2D uWater;',
      'uniform vec3 uSunDir;',
      'uniform float uAmbient;',
      'uniform float uSunGain;',
      'uniform float uNightGain;',
      'uniform float uSpec;',
      'uniform vec3 uRimColor;',
      'uniform float uRimGain;',
      'varying vec2 vUv;',
      'varying vec3 vN;',
      'varying vec3 vWorld;',
      'void main() {',
      '  vec3 N = normalize(vN);',
      '  vec3 V = normalize(cameraPosition - vWorld);',
      '  vec3 L = normalize(uSunDir);',
      '  // Blender sphere UVs run south-to-north; NASA equirect textures are north-up.',
      '  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);',
      '  vec3 day = texture2D(uDay, uv).rgb;',
      '  vec3 night = texture2D(uNight, uv).rgb;',
      '  float water = texture2D(uWater, uv).r;',
      '  vec3 gray = vec3(dot(day, vec3(0.299, 0.587, 0.114)));',
      '  day = mix(day, gray * vec3(1.04, 1.0, 0.92), 0.08);',
      '  float ndl = dot(N, L);',
      '  float dayAmount = smoothstep(-0.10, 0.38, ndl);',
      '  vec3 sunlit = day * (uAmbient + max(ndl, 0.0) * uSunGain);',
      '  vec3 nightCol = night * uNightGain + vec3(0.006, 0.010, 0.016);',
      '  vec3 col = mix(nightCol, sunlit, dayAmount);',
      '  vec3 H = normalize(L + V);',
      '  float spec = pow(max(dot(N, H), 0.0), 220.0) * water * uSpec * dayAmount;',
      '  col += vec3(1.0, 0.86, 0.66) * spec;',
      '  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);',
      '  col += uRimColor * fres * uRimGain * (0.25 + 0.75 * dayAmount);',
      '  gl_FragColor = vec4(col, 1.0);',
      '}',
    ].join('\n'),
  });
}
function applyThemeCopy(theme) {
  const c = THEME_COPY[theme] || THEME_COPY.tech;
  document.title = c.title;
  if (dom.metaTheme) dom.metaTheme.setAttribute('content', c.themeColor);
  if (dom.stage) dom.stage.setAttribute('aria-label', c.stageLabel);
  const setText = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = value; };
  setText('brandMain', c.brandMain);
  setText('brandSub', c.brandSub);
  setText('liveText', c.live);
  setText('eyebrowMain', c.eyebrowMain);
  setText('eyebrowZh', c.eyebrowZh);
  setText('heroTitle', c.heroTitle);
  setText('heroLatin', c.heroLatin);
  setText('heroCopy', c.heroCopy);
  setText('axisLabelEn', c.axisLabelEn);
  setText('axisLabelZh', c.axisLabelZh);
  setText('hintDrag', c.hintDrag);
  setText('hintScroll', c.hintScroll);
  setText('hintClick', c.hintClick);
  setText('readoutHeadMain', c.readoutHeadMain);
  setText('readoutHeadZh', c.readoutHeadZh);
  setText('emptyTitle', c.emptyTitle);
  setText('emptyLatin', c.emptyLatin);
  setText('emptyCopy', c.emptyCopy);
}
function applyThemeScene(theme) {
  if (!earthCore || !materialRefs || !materialRefs.M_EarthHolo || !pulseRefs) return;
  const M = materialRefs;
  // Meshopt-packed GLBs wrap each named mesh in an identity group.  Assign the
  // surface material to the actual mesh children while keeping `earthCore` as
  // the stable named anchor for markers and raycasting.
  const setCoreMaterial = (mat) => {
    if (earthCore.isMesh) { earthCore.material = mat; return; }
    earthCore.traverse((child) => { if (child.isMesh) child.material = mat; });
  };
  if (theme === 'military') {
    if (starfield) starfield.visible = false;
    if (realEarthMat) setCoreMaterial(realEarthMat);
    if (earthDetailObjs.dots) earthDetailObjs.dots.forEach((o) => { o.visible = false; });
    if (earthDetailObjs.holo) earthDetailObjs.holo.forEach((o) => { o.visible = false; });
    if (earthDetailObjs.graticule) earthDetailObjs.graticule.visible = true;
    if (M.M_Grid) {
      M.M_Grid.color.set('#4a3a22');
      M.M_Grid.emissive.set('#e2b36b');
      M.M_Grid.emissiveIntensity = 0.34;
      M.M_Grid.opacity = 0.55;
    }
    if (M.M_CyanGlow) {
      M.M_CyanGlow.color.set('#6a4a20');
      M.M_CyanGlow.emissive.set('#ffbf6b');
      M.M_CyanGlow.emissiveIntensity = 3.2;
    }
    if (M.M_AmberGlow) {
      M.M_AmberGlow.color.set('#aa7c38');
      M.M_AmberGlow.emissive.set('#ffb05a');
      M.M_AmberGlow.emissiveIntensity = 2.2;
      pulseRefs.amberGlow = 2.2;
    }
    if (M.M_Lens) {
      M.M_Lens.color.set('#8a6c47');
      M.M_Lens.emissive.set('#ffe3bd');
      M.M_Lens.emissiveIntensity = 3.3;
      pulseRefs.lens = 3.3;
    }
    pulseRefs.atmo = 0.30;
    if (atmosphere) {
      atmosphere.material.uniforms.uColor.value.set('#ffc078');
      atmosphere.material.uniforms.uPower.value = 2.7;
      atmosphere.material.uniforms.uIntensity.value = pulseRefs.atmo;
    }
    if (bloomPass) {
      bloomPass.strength = 0.34;
      bloomPass.radius = 0.42;
      bloomPass.threshold = 0.80;
    }
  } else {
    if (starfield) starfield.visible = true;
    setCoreMaterial(M.M_EarthHolo);
    if (earthDetailObjs.dots) earthDetailObjs.dots.forEach((o) => { o.visible = true; });
    if (earthDetailObjs.holo) earthDetailObjs.holo.forEach((o) => { o.visible = true; });
    if (earthDetailObjs.graticule) earthDetailObjs.graticule.visible = true;
    M.M_EarthHolo.color.set('#8ed7e6');
    M.M_EarthHolo.emissive.set('#6fdcff');
    // after removing the view-fixed specular sheen, lift the ocean with a uniform,
    // rotation-independent emissive glow so the globe keeps its depth and color
    M.M_EarthHolo.emissiveIntensity = 1.65;
    M.M_EarthHolo.roughness = 1.0;
    M.M_EarthHolo.metalness = 0.0;
    M.M_EarthHolo.specularIntensity = 0.0;
    M.M_EarthHolo.envMapIntensity = 0.0;
    if (M.M_Grid) {
      M.M_Grid.color.set('#051a21');
      M.M_Grid.emissive.set('#6ac5d8');
      M.M_Grid.emissiveIntensity = 0.85;
      M.M_Grid.opacity = 0.8;
    }
    if (M.M_DotCyan) {
      M.M_DotCyan.color.set('#0d4d61');
      M.M_DotCyan.emissive.set('#6be6ff');
      M.M_DotCyan.emissiveIntensity = 1.7;
    }
    if (M.M_DotAmber) {
      M.M_DotAmber.color.set('#61330a');
      M.M_DotAmber.emissive.set('#ff8f2b');
      M.M_DotAmber.emissiveIntensity = 4.2;
      pulseRefs.dotAmber = 4.2;
    }
    if (M.M_CyanGlow) {
      M.M_CyanGlow.color.set('#0a3847');
      M.M_CyanGlow.emissive.set('#3dd1ff');
      M.M_CyanGlow.emissiveIntensity = 3.2;
    }
    if (M.M_AmberGlow) {
      M.M_AmberGlow.color.set('#66330a');
      M.M_AmberGlow.emissive.set('#ff7a1c');
      M.M_AmberGlow.emissiveIntensity = 2.15;
      pulseRefs.amberGlow = 2.15;
    }
    if (M.M_Lens) {
      M.M_Lens.color.set('#266675');
      M.M_Lens.emissive.set('#a8f0ff');
      M.M_Lens.emissiveIntensity = 3.15;
      pulseRefs.lens = 3.15;
    }
    pulseRefs.atmo = 0.40;
    if (atmosphere) {
      atmosphere.material.uniforms.uColor.value.set('#3fd5ff');
      atmosphere.material.uniforms.uPower.value = 3.2;
      atmosphere.material.uniforms.uIntensity.value = pulseRefs.atmo;
    }
    if (bloomPass) {
      bloomPass.strength = 0.30;
      bloomPass.radius = 0.46;
      bloomPass.threshold = 0.82;
    }
  }
}
function applyTheme(theme, persist = true) {
  const next = (theme === 'military') ? 'military' : 'tech';
  state.theme = next;
  document.body.dataset.theme = next;
  if (dom.milCss) dom.milCss.disabled = (next !== 'military');
  (dom.themeOpts || []).forEach((btn) => {
    const on = btn.dataset.theme === next;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  applyThemeCopy(next);
  applyThemeScene(next);
  if (persist) {
    try { localStorage.setItem('sitmap-theme', next); } catch (err) { /* ignore */ }
  }
  return next;
}

/* ------------------------------------------------------------------ global search
   Offline index: 134 cities + districts + 241 countries (Natural Earth 50m) + curated seas
   + 7 open-ocean reference points + landmarks + ad-hoc lat/lon coordinates.
   Pinyin/province aliases are loaded from assets/city_aliases.json. */
const SEARCH_KIND = {
  city: { glyph: '城', label: '城市 · CITY' },
  district: { glyph: '区', label: '城区 · DISTRICT' },
  country: { glyph: '国', label: '国家 · COUNTRY' },
  sea: { glyph: '海', label: '海域 · SEA' },
  ocean: { glyph: '洋', label: '大洋 · OCEAN' },
  landmark: { glyph: '标', label: '地标 · LANDMARK' },
  school: { glyph: '校', label: '学校 · SCHOOL' },
  coord: { glyph: '⌖', label: '坐标 · COORD' },
};
const COUNTRY_ALIASES = {
  'United States of America': ['usa', 'us', 'america', '美利坚', '美利坚合众国'],
  'United Kingdom': ['uk', 'britain', 'england', '大不列颠', '英格兰'],
  'South Korea': ['南韩', '大韩民国'],
  'North Korea': ['北韩'],
  'Russia': ['俄国', '俄罗斯联邦'],
  'United Arab Emirates': ['阿拉伯联合酋长国'],
  'Czech Republic': ['捷克共和国'],
  'Netherlands': ['尼德兰'],
  'Vietnam': ['越南社会主义共和国'],
  'Taiwan, China': ['台湾', '台湾省'],
  'Hong Kong, China': ['香港', '香港特别行政区', 'hk'],
  'Macao, China': ['澳门', '澳门特别行政区', 'macau'],
};
const SEA_ALIASES = {
  '南海': ['南中国海', 'south china sea'],
  '台湾海峡': ['台海'],
  '北部湾': ['东京湾'],
  '泰国湾': ['暹罗湾'],
  '印度尼西亚海': ['印尼海'],
  '里海': ['caspian sea'],
};
const LANDMARK_ROWS = [
  // lat, lon, 中文名, English, 地区副标题, aliases
  [40.3540, 116.0060, '八达岭长城', 'BADALING GREAT WALL', '中国 · 北京', ['长城', '万里长城', 'great wall']],
  [39.9163, 116.3972, '北京故宫', 'FORBIDDEN CITY', '中国 · 北京', ['故宫', '紫禁城', '故宫博物院']],
  [39.9033, 116.3976, '天安门广场', 'TIANANMEN SQUARE', '中国 · 北京', ['天安门']],
  [31.2400, 121.4900, '上海外滩', 'THE BUND', '中国 · 上海', ['外滩']],
  [31.2397, 121.4998, '东方明珠塔', 'ORIENTAL PEARL TOWER', '中国 · 上海', ['东方明珠']],
  [30.5443, 114.3025, '黄鹤楼', 'YELLOW CRANE TOWER', '中国 · 湖北', ['武汉黄鹤楼']],
  [30.2489, 120.1456, '杭州西湖', 'WEST LAKE', '中国 · 浙江', ['西湖']],
  [34.3841, 109.2785, '秦始皇兵马俑', 'TERRACOTTA ARMY', '中国 · 陕西', ['兵马俑']],
  [29.1170, 110.4790, '张家界', 'ZHANGJIAJIE NATIONAL FOREST PARK', '中国 · 湖南', ['张家界国家森林公园']],
  [33.2600, 103.9200, '九寨沟', 'JIUZHAIGOU VALLEY', '中国 · 四川', []],
  [29.6578, 91.1170, '布达拉宫', 'POTALA PALACE', '中国 · 西藏', ['拉萨布达拉宫']],
  [24.7800, 110.5000, '桂林漓江', 'LI RIVER · GUILIN', '中国 · 广西', ['漓江', '桂林山水']],
  [22.2930, 114.1690, '维多利亚港', 'VICTORIA HARBOUR', '中国 · 香港', ['维港', '香港维多利亚港']],
  [25.0339, 121.5645, '台北101', 'TAIPEI 101', '中国 · 台湾', []],
  [27.9881, 86.9250, '珠穆朗玛峰', 'MOUNT EVEREST', '中国 / 尼泊尔 · 喜马拉雅', ['珠峰', 'everest', '圣母峰']],
  [48.8584, 2.2945, '埃菲尔铁塔', 'EIFFEL TOWER', '法国 · 法兰西岛', ['巴黎铁塔']],
  [48.8606, 2.3376, '卢浮宫', 'LOUVRE MUSEUM', '法国 · 法兰西岛', ['卢浮宫博物馆']],
  [48.8738, 2.2950, '巴黎凯旋门', 'ARC DE TRIOMPHE', '法国 · 法兰西岛', ['凯旋门']],
  [51.5007, -0.1246, '大本钟', 'BIG BEN', '英国 · 伦敦', ['伊丽莎白塔']],
  [51.5055, -0.0754, '伦敦塔桥', 'TOWER BRIDGE', '英国 · 伦敦', []],
  [51.5014, -0.1419, '白金汉宫', 'BUCKINGHAM PALACE', '英国 · 伦敦', []],
  [51.1789, -1.8262, '巨石阵', 'STONEHENGE', '英国 · 威尔特郡', []],
  [40.6892, -74.0445, '自由女神像', 'STATUE OF LIBERTY', '美国 · 纽约', []],
  [40.7580, -73.9855, '纽约时代广场', 'TIMES SQUARE', '美国 · 纽约', ['时代广场']],
  [38.8977, -77.0365, '白宫', 'THE WHITE HOUSE', '美国 · 华盛顿', []],
  [37.8199, -122.4783, '金门大桥', 'GOLDEN GATE BRIDGE', '美国 · 旧金山', []],
  [34.0928, -118.3287, '好莱坞', 'HOLLYWOOD', '美国 · 洛杉矶', ['好莱坞标志']],
  [36.1069, -112.1129, '科罗拉多大峡谷', 'GRAND CANYON', '美国 · 亚利桑那', ['大峡谷']],
  [-33.8568, 151.2153, '悉尼歌剧院', 'SYDNEY OPERA HOUSE', '澳大利亚 · 新南威尔士', []],
  [-25.3444, 131.0369, '乌鲁鲁', 'ULURU · AYERS ROCK', '澳大利亚 · 北领地', ['艾尔斯岩']],
  [-18.2871, 147.6992, '大堡礁', 'GREAT BARRIER REEF', '澳大利亚 · 昆士兰', []],
  [35.3606, 138.7274, '富士山', 'MOUNT FUJI', '日本 · 本州', []],
  [35.6586, 139.7454, '东京塔', 'TOKYO TOWER', '日本 · 东京', []],
  [34.9949, 135.7850, '清水寺', 'KIYOMIZU-DERA', '日本 · 京都', []],
  [34.6851, 135.8048, '奈良公园', 'NARA PARK', '日本 · 奈良', []],
  [27.1751, 78.0421, '泰姬陵', 'TAJ MAHAL', '印度 · 阿格拉', []],
  [29.9792, 31.1342, '吉萨金字塔', 'PYRAMIDS OF GIZA', '埃及 · 吉萨', ['金字塔', '胡夫金字塔']],
  [30.0478, 31.2336, '埃及博物馆', 'EGYPTIAN MUSEUM', '埃及 · 开罗', []],
  [41.8902, 12.4922, '罗马斗兽场', 'COLOSSEUM', '意大利 · 罗马', ['斗兽场']],
  [43.7230, 10.3966, '比萨斜塔', 'LEANING TOWER OF PISA', '意大利 · 比萨', []],
  [41.4036, 2.1744, '圣家族大教堂', 'SAGRADA FAMILIA', '西班牙 · 巴塞罗那', ['圣家堂']],
  [-13.1631, -72.5450, '马丘比丘', 'MACHU PICCHU', '秘鲁 · 库斯科', []],
  [-22.9519, -43.2105, '里约基督像', 'CHRIST THE REDEEMER', '巴西 · 里约热内卢', ['基督像', '救世基督像']],
  [43.0962, -79.0377, '尼亚加拉瀑布', 'NIAGARA FALLS', '加拿大 / 美国 · 安大略', []],
  [25.1972, 55.2744, '哈利法塔', 'BURJ KHALIFA', '阿联酋 · 迪拜', ['迪拜塔', '迪拜哈利法塔']],
  [36.3932, 25.4615, '圣托里尼', 'SANTORINI', '希腊 · 南爱琴', []],
  [13.4125, 103.8670, '吴哥窟', 'ANGKOR WAT', '柬埔寨 · 暹粒', []],
  [20.9101, 107.1839, '下龙湾', 'HA LONG BAY', '越南 · 广宁', ['海上桂林']],
  [55.7539, 37.6208, '莫斯科红场', 'RED SQUARE', '俄罗斯 · 莫斯科', ['红场']],
  [55.7525, 37.6231, '圣瓦西里大教堂', "SAINT BASIL'S CATHEDRAL", '俄罗斯 · 莫斯科', ['圣瓦西里主教座堂']],
  [53.5587, 108.1650, '贝加尔湖', 'LAKE BAIKAL', '俄罗斯 · 西伯利亚', []],
  [30.3285, 35.4444, '佩特拉古城', 'PETRA', '约旦 · 马安', ['佩特拉']],
  [-27.1212, -109.3664, '复活节岛石像', 'MOAI · EASTER ISLAND', '智利 · 复活节岛', ['复活节岛', '摩艾石像']],
  [-3.0674, 37.3556, '乞力马扎罗山', 'MOUNT KILIMANJARO', '坦桑尼亚 · 乞力马扎罗', ['乞力马扎罗']],
  [-17.9243, 25.8572, '维多利亚瀑布', 'VICTORIA FALLS', '赞比亚 / 津巴布韦 · 南部非洲', ['莫西奥图尼亚瀑布']],
  [29.5394, 106.6046, '老君洞道观', 'LAOJUN CAVE TAOIST TEMPLE', '中国 · 重庆 · 南岸', ['老君洞', '重庆老君洞', '老君坡', 'laojundong', 'laojun cave', 'laojun dong', 'chongqing laojundong']],
  [28.1743, 112.9572, '橘子洲头', 'ORANGE ISLE HEAD', '中国 · 湖南 · 长沙', ['橘子洲', '桔子洲', '桔子洲头', '橘子洲景区', 'juzizhou', 'juzizhoutou', 'orange isle', 'orange island']],
  [30.5888, 114.2978, '黎黄陂路', 'LIHUANGPI ROAD', '中国 · 湖北 · 武汉 · 江岸', ['黎黄陂路步行街', '黎黄陂路街头博物馆', '汉口黎黄陂路', 'lihuangpilu', 'lihuangpi road', 'lihuangpi street']],
  [30.5442, 114.3733, '凌波门', 'LINGBOMEN · WUHAN UNIVERSITY', '中国 · 湖北 · 武汉 · 武昌', ['武大凌波门', '武汉大学凌波门', '东湖凌波门', '凌波门栈桥', 'lingbomen', 'lingbo gate', 'lingbo gate wuhan']],
  [29.5680, 115.9780, '庐山', 'MOUNT LU', '中国 · 江西 · 九江', ['庐山风景区', '庐山风景名胜区', '江西庐山', '九江庐山', 'lushan', 'mount lu', 'lushan mountain', '牯岭']],
];
const OCEAN_POINTS = [
  ['北太平洋', 30, -160], ['南太平洋', -32, -140], ['北大西洋', 35, -45], ['南大西洋', -25, -15],
  ['印度洋', -15, 75], ['北冰洋', 75, 0], ['南大洋', -62, 90],
];
const POPULAR_SEARCH_KEYS = ['city:北京', 'city:上海', 'country:France', 'sea:南海', 'city:纽约', 'city:悉尼', 'landmark:埃菲尔铁塔'];
// These two stay searchable, but are kept out of the quick-pick / recent list.
// The school stays searchable, but it is never auto-inserted into quick picks / recent history —
// the initial location of the app remains the home district (Tianshan), not the school.
const HIDDEN_SEARCH_KEYS = new Set(['city:乌鲁木齐', ...URUMQI_DISTRICTS.map((d) => `district:乌鲁木齐 · ${d.name}`), ...FOCUS_SCHOOLS.map((s) => s.key)]);
const SEARCH_RECENT_KEY = 'earth-online-search-recent-v1';
let CITY_ALIASES_EXTRA = {};
let SEARCH_ITEMS = [];
let SEARCH_BY_KEY = new Map();
let searchResults = [];
let searchActive = -1;
let searchOpen = false;
let searchRecent = [];
let searchComposing = false;

function searchNorm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s·\-_'".,，。、’]/g, '');
}
function ringStats(ring) {
  const n = ring.length;
  const x0 = ring[0][0];
  let a = 0, cx = 0, cy = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n];
    const x1 = p[0] + 360 * Math.round((x0 - p[0]) / 360);
    const x2 = q[0] + 360 * Math.round((x0 - q[0]) / 360);
    const y1 = p[1], y2 = q[1];
    if (x1 < minX) minX = x1; if (x1 > maxX) maxX = x1;
    if (y1 < minY) minY = y1; if (y1 > maxY) maxY = y1;
    const f = x1 * y2 - x2 * y1;
    a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
  }
  const area = Math.abs(a) * 0.5;
  if (Math.abs(a) < 1e-10) return { lon: x0, lat: ring[0][1], area: 0, tx: (minX + maxX) / 2, ty: (minY + maxY) / 2, minX, maxX, minY, maxY };
  return { lon: wrapLon(cx / (3 * a)), lat: cy / (3 * a), area, tx: cx / (3 * a), ty: cy / (3 * a), minX, maxX, minY, maxY };
}
function polygonPoint(poly) {
  const outer = poly[0];
  const st = ringStats(outer);
  if (pointInArea(st.lon, st.lat, poly)) return { lat: st.lat, lon: st.lon, area: st.area };
  let best = null, bestD = Infinity;
  const NX = 32, NY = 32;
  for (let gy = 1; gy < NY; gy++) {
    for (let gx = 1; gx < NX; gx++) {
      const ux = st.minX + (st.maxX - st.minX) * gx / NX;
      const y = st.minY + (st.maxY - st.minY) * gy / NY;
      const lon = wrapLon(ux);
      if (!pointInArea(lon, y, poly)) continue;
      const d = (ux - st.tx) ** 2 + (y - st.ty) ** 2;
      if (d < bestD) { bestD = d; best = { lat: y, lon, area: st.area }; }
    }
  }
  return best;
}
function featurePoint(f) {
  const g = f && f.geometry;
  if (!g) return null;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  let best = null;
  for (const poly of polys) {
    const pt = polygonPoint(poly);
    if (pt && (!best || pt.area > best.area)) best = pt;
  }
  return best;
}
function waterPointInPolygon(poly) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of poly) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  let bestWater = null, bestWaterD = Infinity, bestAny = null, bestAnyD = Infinity;
  const NX = 22, NY = 22;
  for (let gy = 1; gy < NY; gy++) {
    for (let gx = 1; gx < NX; gx++) {
      const lon = minX + (maxX - minX) * gx / NX;
      const lat = minY + (maxY - minY) * gy / NY;
      if (!pointInRing(lon, lat, poly)) continue;
      const d = (lon - cx) ** 2 + (lat - cy) ** 2;
      if (d < bestAnyD) { bestAnyD = d; bestAny = { lon, lat }; }
      if (!countryAt(lat, lon) && !isLandAt(lat, lon) && d < bestWaterD) { bestWaterD = d; bestWater = { lon, lat }; }
    }
  }
  return bestWater || bestAny;
}
function searchPush(item) {
  const base = [item.zh, item.en, ...(item.aliases || []), item.sub || ''].join(' ');
  item._norm = base.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  item._zh = searchNorm(item.zh);
  item._en = searchNorm(item.en);
  item._aliases = (item.aliases || []).map(searchNorm).filter(Boolean);
  SEARCH_ITEMS.push(item);
  SEARCH_BY_KEY.set(item.key, item);
}
function buildSearchIndex() {
  SEARCH_ITEMS = [];
  SEARCH_BY_KEY = new Map();
  // 1) cities
  const cityAliases = {
    '北京': ['首都', '帝都', ' Peking', 'Beijing'], '上海': ['魔都', 'Shanghai'], '香港': ['hk', 'Hong Kong'],
    '纽约': ['new york', 'nyc'], '洛杉矶': ['los angeles', 'la'], '旧金山': ['san francisco', 'sf'],
    '东京': ['tokyo'], '大阪': ['osaka'], '伦敦': ['london'], '巴黎': ['paris'], '罗马': ['rome'],
    '莫斯科': ['moscow'], '开罗': ['cairo'], '迪拜': ['dubai'], '悉尼': ['sydney'], '多伦多': ['toronto'],
  };
  for (const c of CITIES) {
    const isWuhan = c.zh === '武汉';
    const zh = isWuhan ? '武汉 · 东湖' : c.zh;
    const en = isWuhan ? 'WUHAN · EAST LAKE' : c.en;
    const aliases = [c.zh, c.en, c.country, c.countryEn, ...(cityAliases[c.zh] || []), ...(CITY_ALIASES_EXTRA[c.zh] || [])];
    if (isWuhan) aliases.push('东湖', 'east lake');
    searchPush({
      key: `city:${c.zh}`, kind: 'city', zh, en, sub: `${c.country} · ${c.continent}`,
      lat: c.lat, lon: c.lon, aliases, rank: 30, override: null,
    });
  }
  // 1b) districts: named sub-city locations (override nearest-city lookup)
  for (const [lat, lon, zh, en, sub, aliases] of DISTRICT_ROWS) {
    searchPush({
      key: `district:${zh}`, kind: 'district', zh, en, sub, lat, lon,
      aliases: [zh, en, ...aliases, ...(CITY_ALIASES_EXTRA[zh] || [])], rank: 33,
      override: { zh, en: en.toUpperCase(), region: sub },
    });
  }
  // 1c) priority campuses: searchable, but kept out of quick picks/recent history.
  for (const S of FOCUS_SCHOOLS) {
    searchPush({
      key: S.key, kind: 'school', zh: S.name, en: S.en,
      sub: S.region,
      lat: S.lat, lon: S.lon, aliases: [...S.aliases], rank: 38,
      override: S.override,
    });
  }
  // 2) countries (Natural Earth 1:50m administratively recognised areas)
  if (GEO_FEATURES) {
    for (const f of GEO_FEATURES) {
      const pt = featurePoint(f);
      if (!pt) continue;
      const aliases = [f.en, ...(COUNTRY_ALIASES[f.en] || [])];
      const sub = f.czh === f.szh ? f.czh : `${f.czh} · ${f.szh}`;
      searchPush({
        key: `country:${f.en}`, kind: 'country', zh: f.zh, en: f.en, sub,
        lat: pt.lat, lon: pt.lon, aliases, rank: 22,
        override: { zh: f.zh, en: f.en.toUpperCase(), region: sub },
      });
    }
  }
  // 3) named seas (representative water point inside each polygon)
  for (const [zh, en, ocean, kind, polys] of MARINE_AREAS) {
    let pt = null;
    for (const poly of polys) {
      const c = waterPointInPolygon(poly);
      if (c) { pt = c; break; }
    }
    if (!pt) continue;
    const sub = `${ocean} · ${kind}`;
    searchPush({
      key: `sea:${zh}`, kind: 'sea', zh, en, sub, lat: pt.lat, lon: pt.lon,
      aliases: [...(SEA_ALIASES[zh] || [])], rank: 24,
      override: { zh, en: en.toUpperCase(), region: sub },
    });
  }
  // 4) open-ocean reference points
  for (const [name, lat, lon] of OCEAN_POINTS) {
    const g = geoFromPoint(lat, lon, false);
    searchPush({
      key: `ocean:${name}`, kind: 'ocean', zh: g.zh, en: g.en, sub: g.region, lat, lon,
      aliases: [name], rank: 20,
      override: { zh: g.zh, en: g.en, region: g.region },
    });
  }
  // 5) landmarks
  for (const [lat, lon, zh, en, sub, aliases] of LANDMARK_ROWS) {
    searchPush({
      key: `landmark:${zh}`, kind: 'landmark', zh, en, sub, lat, lon,
      aliases, rank: 25,
      override: { zh, en: en.toUpperCase(), region: sub },
    });
  }
  // 6) recently searched keys
  try {
    const raw = JSON.parse(localStorage.getItem(SEARCH_RECENT_KEY) || '[]');
    if (Array.isArray(raw)) {
      const valid = raw.filter((k) => typeof k === 'string' && SEARCH_BY_KEY.has(k));
      const cleaned = valid.filter((k) => !HIDDEN_SEARCH_KEYS.has(k)).slice(0, 6);
      searchRecent = cleaned;
      if (cleaned.length !== valid.length) {
        try { localStorage.setItem(SEARCH_RECENT_KEY, JSON.stringify(cleaned)); } catch (err) { /* ignore */ }
      }
    }
  } catch (err) { searchRecent = []; }
}
function scoreSearchItem(it, q) {
  const qn = searchNorm(q);
  if (!qn) return 0;
  const zh = it._zh, en = it._en, al = it._aliases;
  const hay = it._norm;
  let s = 0;
  if (qn === zh) s = 1400;
  else if (qn === en) s = 1380;
  else if (al.includes(qn)) s = 1260;
  else if (zh.startsWith(qn)) s = 1050;
  else if (en.startsWith(qn)) s = 980;
  else if (al.some((a) => a.startsWith(qn))) s = 900;
  else if (zh.includes(qn)) s = 820;
  else if (en.includes(qn)) s = 760;
  else if (al.some((a) => a.includes(qn))) s = 700;
  else if (hay.replace(/\s+/g, '').includes(qn)) s = 560;
  if (!s) {
    const toks = q.toLowerCase().split(/[\s,，·\-_]+/).map(searchNorm).filter(Boolean);
    if (toks.length > 1 && toks.every((t) => hay.includes(t))) s = 440;
  }
  return s ? s + it.rank : 0;
}
function parseCoordQuery(raw) {
  let s = String(raw || '').trim().replace(/，/g, ',').replace(/[°度]/g, ' ').replace(/\s+/g, ' ');
  s = s.replace(/北纬/g, 'N ').replace(/南纬/g, 'S ').replace(/东经/g, 'E ').replace(/西经/g, 'W ');
  const m = s.match(/^([NSEW])?\s*([+-]?\d{1,3}(?:\.\d+)?)\s*([NSEW])?\s*[,\s]\s*([NSEW])?\s*([+-]?\d{1,3}(?:\.\d+)?)\s*([NSEW])?\s*$/i);
  if (!m) return null;
  let h1 = (m[1] || m[3] || '').toUpperCase();
  let h2 = (m[4] || m[6] || '').toUpperCase();
  if (h1 && h1 !== 'N' && h1 !== 'S') return null;
  if (h2 && h2 !== 'E' && h2 !== 'W') return null;
  let a = parseFloat(m[2]), b = parseFloat(m[5]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (!h1 && Math.abs(a) > 90 && Math.abs(b) <= 90 && (h2 === 'E' || h2 === 'W' || !h2)) { const t = a; a = b; b = t; const th = h1; h1 = h2; h2 = th; }
  if (h1 === 'N' || h1 === 'S') a = Math.abs(a) * (h1 === 'S' ? -1 : 1);
  if (h2 === 'E' || h2 === 'W') b = Math.abs(b) * (h2 === 'W' ? -1 : 1);
  if (Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  return { lat: a, lon: b };
}
function makeCoordItem(lat, lon) {
  return {
    key: `coord:${lat.toFixed(4)},${lon.toFixed(4)}`, kind: 'coord',
    zh: `${fmtLat(lat)} · ${fmtLon(lon)}`, en: 'CUSTOM COORDINATE', sub: '自定义坐标 · 飞抵标定',
    lat, lon, aliases: [], rank: 100, override: null,
  };
}
function searchFind(raw) {
  const q = String(raw || '').trim();
  if (!q) {
    const keys = [...searchRecent];
    for (const k of POPULAR_SEARCH_KEYS) if (!keys.includes(k)) keys.push(k);
    const items = keys.map((k) => SEARCH_BY_KEY.get(k)).filter(Boolean).slice(0, 7);
    return { items, head: searchRecent.length ? '最近搜索 / 热门地点 · QUICK PICKS' : '热门地点 · QUICK PICKS' };
  }
  const scored = [];
  for (const it of SEARCH_ITEMS) {
    const sc = scoreSearchItem(it, q);
    if (sc > 0) scored.push({ it, sc });
  }
  scored.sort((a, b) => b.sc - a.sc || a.it.rank - b.it.rank || a.it.zh.length - b.it.zh.length);
  let items = scored.slice(0, 8).map((x) => x.it);
  const coord = parseCoordQuery(q);
  let head = null;
  if (coord) {
    items = [makeCoordItem(coord.lat, coord.lon), ...items].slice(0, 8);
    head = '自定义坐标 · COORDINATE';
  }
  return { items, head };
}
function refreshSearch(raw = dom.searchInput.value, open = true) {
  const q = String(raw || '');
  dom.searchClear.hidden = q.length === 0;
  dom.searchWrap.classList.toggle('has-query', q.length > 0);
  const res = searchFind(q);
  searchResults = res.items;
  searchActive = res.items.length ? 0 : -1;
  const box = dom.searchResults;
  box.textContent = '';
  if (res.head) {
    const h = document.createElement('div'); h.className = 'sr-head'; h.textContent = res.head; box.appendChild(h);
  }
  if (!res.items.length) {
    const d = document.createElement('div'); d.className = 'sr-empty';
    d.innerHTML = '未找到匹配地点。<br>试试 <b>城市名</b>、<b>国家名</b>、<b>南海</b>、<b>埃菲尔铁塔</b>，或输入 <b>30.57N 114.38E</b>。';
    box.appendChild(d);
  } else {
    res.items.forEach((it, i) => {
      const meta = SEARCH_KIND[it.kind] || SEARCH_KIND.landmark;
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'sr-item' + (i === searchActive ? ' active' : '');
      btn.id = `search-opt-${i}`; btn.dataset.index = String(i);
      btn.setAttribute('role', 'option'); btn.setAttribute('aria-selected', i === searchActive ? 'true' : 'false');
      const ico = document.createElement('span'); ico.className = 'sr-ico'; ico.setAttribute('aria-hidden', 'true'); ico.textContent = meta.glyph;
      const main = document.createElement('span'); main.className = 'sr-main';
      const zh = document.createElement('span'); zh.className = 'sr-zh'; zh.textContent = it.zh;
      const sub = document.createElement('span'); sub.className = 'sr-sub'; sub.textContent = it.sub || '';
      main.append(zh, sub);
      const side = document.createElement('span'); side.className = 'sr-side';
      const en = document.createElement('span'); en.className = 'sr-en'; en.textContent = (it.en || '').toUpperCase();
      const kd = document.createElement('span'); kd.className = 'sr-kind'; kd.textContent = meta.label;
      side.append(en, kd);
      btn.append(ico, main, side);
      box.appendChild(btn);
    });
  }
  box.hidden = !open;
  searchOpen = !!open;
  dom.searchInput.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open && searchActive >= 0) dom.searchInput.setAttribute('aria-activedescendant', `search-opt-${searchActive}`);
  else dom.searchInput.removeAttribute('aria-activedescendant');
}
function setSearchActive(index) {
  const n = searchResults.length;
  if (!n) { searchActive = -1; dom.searchInput.removeAttribute('aria-activedescendant'); return; }
  searchActive = ((index % n) + n) % n;
  dom.searchResults.querySelectorAll('.sr-item').forEach((el, idx) => {
    const on = idx === searchActive;
    el.classList.toggle('active', on);
    el.setAttribute('aria-selected', on ? 'true' : 'false');
    if (on) el.scrollIntoView({ block: 'nearest' });
  });
  dom.searchInput.setAttribute('aria-activedescendant', `search-opt-${searchActive}`);
}
function closeSearchResults() {
  if (!dom.searchResults) return;
  dom.searchResults.hidden = true;
  searchOpen = false;
  searchActive = -1;
  dom.searchInput.setAttribute('aria-expanded', 'false');
  dom.searchInput.removeAttribute('aria-activedescendant');
}
function rememberSearch(item) {
  if (HIDDEN_SEARCH_KEYS.has(item.key)) return;
  searchRecent = [item.key, ...searchRecent.filter((k) => k !== item.key)].slice(0, 5);
  try { localStorage.setItem(SEARCH_RECENT_KEY, JSON.stringify(searchRecent)); } catch (err) { /* ignore */ }
}
function selectSearchItem(item) {
  if (!item) return;
  dom.searchInput.value = item.kind === 'coord' ? `${fmtLat(item.lat)} · ${fmtLon(item.lon)}` : item.zh;
  dom.searchClear.hidden = false;
  dom.searchWrap.classList.add('has-query');
  closeSearchResults();
  dom.searchInput.blur();
  dom.gl.focus({ preventScroll: true });
  rememberSearch(item);
  if (state.picked) clearPick(true);
  if (state.zoom < 0.995) setZoom(1, true);
  sfx.search();
  briefing.ensureAutoStart();
  const override = item.kind === 'coord' ? null : Object.assign({ kind: item.kind }, item.override || { zh: item.zh, en: item.en.toUpperCase(), region: item.sub });
  startViewTween(clamp(item.lat, -68, 68), item.lon, 1.2, () => { showPick(item.lat, item.lon, new Date(), override); });
}
function focusSearch() {
  if (!dom.searchInput) return;
  dom.searchInput.focus({ preventScroll: true });
  dom.searchInput.select();
  refreshSearch(dom.searchInput.value, true);
}
function bindSearch() {
  buildSearchIndex();
  const input = dom.searchInput, box = dom.searchResults, wrap = dom.searchWrap;
  input.addEventListener('input', () => {
    if (searchComposing) return;
    refreshSearch(input.value, true);
  });
  input.addEventListener('compositionstart', () => { searchComposing = true; });
  input.addEventListener('compositionend', () => { searchComposing = false; refreshSearch(input.value, true); });
  input.addEventListener('focus', () => { if (!searchOpen) refreshSearch(input.value, true); });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || searchComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!searchOpen) { refreshSearch(input.value, true); return; }
      setSearchActive(searchActive + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!searchOpen) { refreshSearch(input.value, true); setSearchActive(searchResults.length - 1); return; }
      setSearchActive(searchActive - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!searchOpen) refreshSearch(input.value, true);
      const it = searchActive >= 0 ? searchResults[searchActive] : searchResults[0];
      if (it) selectSearchItem(it);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (searchOpen) closeSearchResults();
      else input.blur();
    } else if (e.key === 'Tab') {
      closeSearchResults();
    }
  });
  dom.searchClear.addEventListener('click', () => {
    input.value = '';
    input.focus({ preventScroll: true });
    refreshSearch('', true);
  });
  box.addEventListener('pointerdown', (e) => e.preventDefault());
  box.addEventListener('click', (e) => {
    const btn = e.target.closest('.sr-item');
    if (!btn) return;
    const idx = Number(btn.dataset.index);
    if (searchResults[idx]) selectSearchItem(searchResults[idx]);
  });
  document.addEventListener('pointerdown', (e) => {
    if (searchOpen && wrap && !wrap.contains(e.target)) closeSearchResults();
  });
}

/* ------------------------------------------------------------------ signal capture HUD
   The reference sequence (boot → scan → 目标锁定 → handoff) turned into a live
   website feature: the real 3D globe stays underneath, while the target is the
   current picked coordinate (or the current view axis when nothing is picked). */
const CAP_LOCK_AT = 5.65;
const CAP_HANDOFF_AT = 8.4;
const PLANAR_CN = "'Noto Sans SC','Source Han Sans SC','Microsoft YaHei',sans-serif";
const PLANAR_MONO = "'JetBrains Mono','IBM Plex Mono',Consolas,monospace";
const LIVE_TILE_CACHE = new Map();
const liveTileUrl = (z, x, y) => `https://tile.openstreetmap.de/${z}/${x}/${y}.png`;
const liveLonToX = (lon) => (lon + 180) / 360;
const liveLatToY = (lat) => {
  const s = Math.sin(lat * Math.PI / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};
const liveXToLon = (x) => x * 360 - 180;
const liveYToLat = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
const liveNiceStep = (v) => {
  for (const s of [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 30]) if (s >= v) return s;
  return 60;
};
// Draw the live OSM tiles one detail step lower than the sharpest source zoom.
// Baked-in place names then appear about twice as large on screen (the densest
// part of the capture map), fewer tiles are requested, and every hand-drawn
// overlay still uses the same WGS84 projection so nothing drifts out of place.
const liveLabelTileZoom = (z, dpr) => Math.min(19, Math.max(2, Math.round(z + Math.log2(dpr) - 0.585)));
let LIVE_FILTER_OK = null;
function liveCanvasFilterOK() {
  if (LIVE_FILTER_OK !== null) return LIVE_FILTER_OK;
  try {
    const a = document.createElement('canvas'); a.width = a.height = 1;
    const ag = a.getContext('2d'); ag.fillStyle = '#000'; ag.fillRect(0, 0, 1, 1);
    const b = document.createElement('canvas'); b.width = b.height = 1;
    const bg = b.getContext('2d'); bg.filter = 'invert(1)'; bg.drawImage(a, 0, 0);
    LIVE_FILTER_OK = bg.getImageData(0, 0, 1, 1).data[0] > 200;
  } catch (e) { LIVE_FILTER_OK = false; }
  return LIVE_FILTER_OK;
}

class SignalCapture {
  constructor() {
    this.root = $('capture');
    this.active = false;
    this.phase = '';
    this.locked = false;
    this.startedAt = 0;
    this.preTheme = null;
    this.v = null;
    this.lastWave = -1;
    this.lastBin = -1;
    this.lastPing = -1;
    this.rangeText = '';
    this._planarKey = '';
    this._planarBase = null;
    this._planarInfo = null;
    this.origin = { lat: INIT_LAT, lon: INIT_LON };
    this.target = { lat: INIT_LAT, lon: INIT_LON, ground: 0, bearing: 0, finalRange: 402, startRange: 3775.4, code: '0201.7' };
    if (this.root) this._build();
  }
  _build() {
    const specBars = Array.from({ length: 42 }, () => '<i></i>').join('');
    this.root.innerHTML = `
      <div class="sg-bg" aria-hidden="true"></div>
      <canvas class="sg-planar" id="sgPlanar" aria-hidden="true"></canvas>
      <div class="sg-vignette" aria-hidden="true"></div>
      <div class="sg-frame" aria-hidden="true"></div>
      <svg class="sg-svg" id="sgSvg" aria-hidden="true"></svg>
      <div class="sg-sweep" aria-hidden="true"></div>
      <div class="sg-wedge" aria-hidden="true"></div>
      <div class="sg-flash" id="sgFlash" aria-hidden="true"></div>
      <header class="sg-top">
        <div class="sg-brand">
          <span class="sg-emblem" aria-hidden="true"></span>
          <div><b>EARTH ONLINE / SIG-01</b><small>SIGNAL CAPTURE · 深空信号捕获终端</small></div>
        </div>
        <div class="sg-top-mid"><b id="sgModeEn">BOOT SEQUENCE</b><em id="sgModeZh">系统自检</em></div>
        <div class="sg-top-right">
          <span class="sg-utc"><i class="sg-rec"></i><span>UTC <span id="sgClock">--:--:--</span></span></span>
          <span class="sg-elapsed" id="sgElapsed">T+00.0</span>
          <button class="sg-btn" id="sgExit" type="button">退出 ESC</button>
        </div>
      </header>

      <aside class="sg-left">
        <div class="sg-headline"><span>SIGNAL ACQUISITION</span><em>信号捕获</em></div>
        <div class="sg-range-label"><span>SLANT RANGE</span><em>斜距</em><i></i><span id="sgLockCode">TGT // 0201.7</span></div>
        <div class="sg-range-row"><span id="sgRange">3775.4</span><span class="sg-unit">KM</span></div>
        <div class="sg-subrow"><span>GROUND <b id="sgGround">0.0 km</b></span><span>AZ <b id="sgSubAz">0.0°</b></span><span>FOV <b>12.60°</b></span></div>
        <div class="sg-block">
          <div class="sg-block-title"><span>NAV TELEMETRY</span><span>导航遥测</span></div>
          <div class="sg-row"><span>AZIMUTH</span><span class="sg-meter"><i id="sgAzBar"></i></span><b id="sgAz">--</b></div>
          <div class="sg-row"><span>ELEVATION</span><span class="sg-meter"><i id="sgElvBar"></i></span><b id="sgElv">--</b></div>
          <div class="sg-row"><span>SNR / CH-01</span><span class="sg-meter"><i id="sgSnrBar"></i></span><b id="sgSnr">--</b></div>
          <div class="sg-row"><span>MAG / X-BAND</span><span class="sg-meter"><i id="sgMagBar"></i></span><b id="sgMag">--</b></div>
        </div>
        <div class="sg-logbox" id="sgLogbox">
          <div class="sg-log"><span>OPTIC CORE · 4.2.1</span><b>[ OK ]</b></div>
          <div class="sg-log"><span>LIDAR / SAR SWEEP</span><b>[ OK ]</b></div>
          <div class="sg-log"><span>GNSS LOCK · WGS 84</span><b>[ OK ]</b></div>
          <div class="sg-log"><span>UPLINK · S-BAND 9.6G</span><b>[ LINK ]</b></div>
          <div class="sg-log"><span>BEAMFORM / CH-01</span><b>[ ARMED ]</b></div>
          <div class="sg-log hot"><span>SEARCH MODE ENGAGED</span><b id="sgLogMode">STANDBY</b></div>
        </div>
      </aside>

      <aside class="sg-right">
        <div class="sg-headline"><span>SIGNAL ANALYSIS</span><em>信号分析</em></div>
        <div class="sg-wave-box">
          <svg id="sgWaveSvg" viewBox="0 0 300 66" preserveAspectRatio="none" aria-hidden="true">
            <path class="sg-wave-grid" d="M0 16H300 M0 33H300 M0 50H300"/>
            <path id="sgWave" d="M0 33H300"/>
          </svg>
        </div>
        <div class="sg-status"><div class="sg-stat" id="sgStat">SYSTEM BOOT</div><div class="sg-stat-zh" id="sgStatZh">初始化地球终端…</div></div>
        <div class="sg-cands">
          <div class="sg-cand-head"><span>CANDIDATES / 候选信号</span><span>LOCK</span></div>
          <div class="sg-cand hot" id="sgCand1"><span>CH-01</span><span>X-BAND</span><b>8.412 GHz</b><i id="sgCandState">STANDBY</i></div>
          <div class="sg-cand"><span>CH-02</span><span>S-BAND</span><b>2.213 GHz</b><i>NO MATCH</i></div>
          <div class="sg-cand"><span>CH-03</span><span>L-BAND</span><b>1.420 GHz</b><i>NO MATCH</i></div>
        </div>
        <div class="sg-headline"><span>SPECTRUM</span><em>射频谱</em></div>
        <div class="sg-spec" id="sgSpec" aria-hidden="true">${specBars}</div>
        <div class="sg-data"><span>DATA LINK <b>S-BAND 9.6G</b></span><b id="sgSnrTag">SNR --</b></div>
        <div class="sg-bin" id="sgBin">00000000 00000000 00000000 00000000</div>
      </aside>

      <div class="sg-lockbox" id="sgLockBox" aria-hidden="true"><i class="tl"></i><i class="tr"></i><i class="bl"></i><i class="br"></i><b id="sgBoxLabel">TGT // --</b></div>
      <div class="sg-lock" id="sgLock" aria-hidden="true">
        <div class="sg-lock-kicker">TARGET ACQUIRED // <span id="sgLockId">0201.7</span></div>
        <div class="sg-lock-main"><span class="sg-lock-zh">目标锁定</span><b>LOCKED</b></div>
        <div class="sg-lock-sub"><span id="sgLockName">—</span><i>·</i><span id="sgLockCoord">—</span></div>
      </div>
      <div class="sg-mapctl" id="sgMapCtl" role="group" aria-label="实时地图缩放控制">
        <button class="sg-mapbtn" id="sgZoomOut" type="button" title="缩小（滚轮向下 / -）" aria-label="缩小地图">−</button>
        <button class="sg-mapbtn" id="sgZoomIn" type="button" title="放大（滚轮向上 / +）" aria-label="放大地图">+</button>
        <button class="sg-mapbtn tgt key" id="sgZoomSchool" type="button" title="聚焦重点校区：乌鲁木齐市大光华高级中学（S）">★校区</button>
        <button class="sg-mapbtn tgt" id="sgZoomFit" type="button" title="回到当前目标的全城视野（F）">全城</button>
        <button class="sg-mapbtn tgt" id="sgZoomCore" type="button" title="飞往乌鲁木齐城区核心区（细看街区）">城区</button>
      </div>

      <footer class="sg-foot">
        <div class="sg-progress">
          <div class="sg-steps"><span data-step="0">01 BOOT</span><span data-step="1">02 SCAN</span><span data-step="2">03 LOCK</span><span data-step="3">04 HANDOFF</span></div>
          <div class="sg-track"><i id="sgFill"></i></div>
          <div class="sg-metarow"><span id="sgPhaseZh">系统自检</span><b id="sgPct">000%</b></div>
        </div>
        <div class="sg-link">SYS 地球 ONLINE · 实景全息地球 / <b>真实坐标解算</b></div>
        <div class="sg-actions"><button class="sg-btn" id="sgReplay" type="button">↻ 重新捕获</button></div>
      </footer>

      <section class="sg-mobile" aria-hidden="true">
        <div class="sg-m-head"><span>SIGNAL CAPTURE · <b id="sgMCode">0201.7</b></span><em id="sgMMode">系统自检</em></div>
        <div class="sg-m-main">
          <div class="sg-m-range"><span id="sgMRange">3775.4</span><span class="sg-m-unit">KM</span></div>
          <div class="sg-m-state"><span id="sgMState">系统自检</span><small id="sgMStateEn">BOOT SEQUENCE</small></div>
        </div>
        <div class="sg-m-target" id="sgMTarget">TGT · —</div>
        <div class="sg-m-track"><i id="sgMFill"></i></div>
        <div class="sg-m-foot">
          <span class="sg-m-meta" id="sgMMeta">T+00.0 · 000%</span>
          <div class="sg-m-actions"><button class="sg-btn primary" id="sgMReplay" type="button">↻ 重新捕获</button><button class="sg-btn" id="sgMExit" type="button">退出</button></div>
        </div>
      </section>
    `;
    const q = (id) => this.root.querySelector(`#${id}`);
    this.el = {
      svg: q('sgSvg'), planarCanvas: q('sgPlanar'), sweep: this.root.querySelector('.sg-sweep'), wedge: this.root.querySelector('.sg-wedge'),
      flash: q('sgFlash'), modeEn: q('sgModeEn'), modeZh: q('sgModeZh'), clock: q('sgClock'), elapsed: q('sgElapsed'),
      exit: q('sgExit'), range: q('sgRange'), ground: q('sgGround'), subAz: q('sgSubAz'), lockCode: q('sgLockCode'),
      az: q('sgAz'), elv: q('sgElv'), snr: q('sgSnr'), mag: q('sgMag'),
      azBar: q('sgAzBar'), elvBar: q('sgElvBar'), snrBar: q('sgSnrBar'), magBar: q('sgMagBar'),
      logMode: q('sgLogMode'), logs: [...this.root.querySelectorAll('.sg-log')],
      wave: q('sgWave'), stat: q('sgStat'), statZh: q('sgStatZh'), cand1: q('sgCand1'), candState: q('sgCandState'),
      bars: [...this.root.querySelectorAll('#sgSpec i')], snrTag: q('sgSnrTag'), bin: q('sgBin'),
      lockBox: q('sgLockBox'), boxLabel: q('sgBoxLabel'), lockId: q('sgLockId'), lockName: q('sgLockName'), lockCoord: q('sgLockCoord'),
      steps: [...this.root.querySelectorAll('.sg-steps span')], fill: q('sgFill'), phaseZh: q('sgPhaseZh'), pct: q('sgPct'),
      replay: q('sgReplay'), mCode: q('sgMCode'), mMode: q('sgMMode'), mRange: q('sgMRange'), mState: q('sgMState'),
      mStateEn: q('sgMStateEn'), mTarget: q('sgMTarget'), mFill: q('sgMFill'), mMeta: q('sgMMeta'), mReplay: q('sgMReplay'), mExit: q('sgMExit'),
      mapCtl: q('sgMapCtl'), zoomOut: q('sgZoomOut'), zoomIn: q('sgZoomIn'), zoomSchool: q('sgZoomSchool'), zoomFit: q('sgZoomFit'), zoomCore: q('sgZoomCore'),
    };
    const bind = (id, fn) => {
      const b = q(id);
      if (b) b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fn(); });
    };
    bind('sgExit', () => this.exit());
    bind('sgMExit', () => this.exit());
    bind('sgReplay', () => this.replay());
    bind('sgMReplay', () => this.replay());
    bind('sgZoomOut', () => this._liveZoomStep(-0.9));
    bind('sgZoomIn', () => this._liveZoomStep(0.9));
    bind('sgZoomSchool', () => this._liveSchoolFocus());
    bind('sgZoomFit', () => this._liveFit());
    bind('sgZoomCore', () => this._liveCore());
    this._bindLiveControls();
  }
  toggle() { if (this.active) this.exit(); else this.start(); }
  _inUrumqi(lat = this.target && this.target.lat, lon = this.target && this.target.lon) {
    return !!URUMQI_FEATURES.length && Number.isFinite(lat) && Number.isFinite(lon) && lat > 42.6 && lat < 45.2 && lon > 86.6 && lon < 89.2;
  }
  _canPlanar() {
    const t = this.target;
    return !!t && Number.isFinite(t.lat) && Number.isFinite(t.lon) && Math.abs(t.lat) <= 84 && Math.abs(t.lon) <= 179.9;
  }
  start() {
    if (!initialized || !earthGroup || !this.root) return false;
    if (this.active) return true;
    if (briefing.hideTimer) { clearTimeout(briefing.hideTimer); briefing.hideTimer = null; }
    if (briefing.started && !briefing.finished) briefing.skip();
    briefing._hideCaptions();
    briefing.autoStarted = true;
    if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
    if (typeof closeSearchResults === 'function') closeSearchResults();
    this.preTheme = state.theme;
    if (state.theme === 'military') applyTheme('tech', false);
    if (!state.picked) {
      // No point selected yet: lock onto the current view centre (the initial view is Tianshan District).
      const inv = new THREE.Quaternion().copy(earthGroup.quaternion).invert();
      const g = localDirToLatLon(new THREE.Vector3(0, 0, 1).applyQuaternion(inv));
      showPick(g.lat, g.lon);
    } else if (typeof startViewTween === 'function') {
      startViewTween(state.picked.lat, state.picked.lon, 0.85);
    }
    setZoom(1);
    this.active = true;
    this.root.hidden = false;
    this.root.setAttribute('aria-hidden', 'false');
    document.body.classList.add('capture-on');
    const btn = $('captureBtn');
    if (btn) { btn.classList.add('on'); btn.setAttribute('aria-pressed', 'true'); }
    this._applyTarget();
    this.layout();
    this._restart();
    return true;
  }
  exit() {
    if (!this.active) return;
    this.active = false;
    this.root.hidden = true;
    this.root.setAttribute('aria-hidden', 'true');
    this.root.classList.remove('locked', 'handoff', 'planar');
    this.live = null;
    if (this.el && this.el.mapCtl) this.el.mapCtl.classList.add('off');
    document.body.classList.remove('capture-on', 'locked');
    const btn = $('captureBtn');
    if (btn) { btn.classList.remove('on'); btn.setAttribute('aria-pressed', 'false'); }
    const prev = this.preTheme;
    this.preTheme = null;
    if (prev && prev !== state.theme) applyTheme(prev, false);
  }
  replay() {
    if (!this.active) { this.start(); return; }
    this.layout();
    this._restart();
  }
  _restart() {
    this.phase = '';
    this.locked = false;
    this.lastWave = -1;
    this.lastBin = -1;
    this.lastPing = -1;
    this.rangeText = '';
    this.root.classList.remove('locked', 'handoff', 'planar');
    document.body.classList.remove('locked');
    this.el.logs.forEach((el) => el.classList.remove('on'));
    this.el.cand1.classList.add('hot');
    this.el.cand1.classList.remove('flash');
    this.el.candState.textContent = 'STANDBY';
    this.el.logMode.textContent = 'STANDBY';
    this.el.lockBox.classList.remove('show', 'flip');
    this.el.flash.classList.remove('go');
    this.el.range.textContent = this.target.startRange.toFixed(1);
    this.el.mRange.textContent = this.target.startRange.toFixed(1);
    if (this._canPlanar() && this.v) this._liveStart(); else this.live = null;
    this.startedAt = performance.now();
    this._setPhase('boot');
  }
  _setPhase(phase) {
    if (phase === this.phase) return;
    this.phase = phase;
    this.locked = phase === 'lock' || phase === 'handoff';
    this.root.dataset.phase = phase;
    this.root.classList.toggle('planar', (phase === 'lock' || phase === 'handoff') && this._canPlanar());
    const COPY = {
      boot: { en: 'BOOT SEQUENCE', zh: '系统自检', stat: 'SYSTEM BOOT', statZh: '初始化地球终端…', step: 0 },
      scan: { en: 'SIGNAL SEARCH', zh: '波束扫描', stat: 'SEARCHING…', statZh: '正在搜索未知信号源…', step: 1 },
      detect: { en: 'SIGNAL DETECTED', zh: '发现信号', stat: 'SIGNAL DETECTED', statZh: '特征比对中 · 锁定轨道…', step: 1 },
      lock: { en: 'TARGET LOCKED', zh: '目标锁定', stat: 'TARGET LOCKED', statZh: '目标已捕获 · 正在校验…', step: 2 },
      handoff: { en: 'HANDOFF COMPLETE', zh: '移交完成', stat: 'HANDOFF COMPLETE', statZh: '目标信息已移交 · 链路保持', step: 3 },
    };
    const c = COPY[phase] || COPY.boot;
    this.el.modeEn.textContent = c.en;
    this.el.modeZh.textContent = c.zh;
    this.el.stat.textContent = c.stat;
    this.el.statZh.textContent = c.statZh;
    this.el.phaseZh.textContent = c.zh;
    this.el.mMode.textContent = c.zh;
    this.el.mState.textContent = c.zh;
    this.el.mStateEn.textContent = c.en;
    this.el.steps.forEach((el, i) => el.classList.toggle('on', i === c.step));
    if (phase === 'lock') {
      this.root.classList.add('locked');
      document.body.classList.add('locked');
      this.el.candState.textContent = 'LOCKED';
      this.el.cand1.classList.remove('flash');
      this.el.logMode.textContent = 'TARGET LOCKED';
      this.el.logs[this.el.logs.length - 1].classList.add('on');
      this._flash();
      sfx.captureCue('lock');
    } else if (phase === 'handoff') {
      this.root.classList.add('handoff');
      this.el.candState.textContent = 'LOCKED';
      this.el.logMode.textContent = 'HANDOFF SENT';
      sfx.captureCue('handoff');
    } else if (phase === 'detect') {
      this.el.candState.textContent = 'ACQUIRING';
      this.el.cand1.classList.add('hot', 'flash');
      this._flashSoft();
      sfx.captureCue('detect');
    } else if (phase === 'scan') {
      this.el.candState.textContent = 'SCANNING';
      this.el.cand1.classList.add('hot', 'flash');
      this.el.logs[this.el.logs.length - 1].classList.add('on');
      sfx.captureCue('scan');
    } else {
      sfx.captureCue('boot');
    }
  }
  _flash() {
    const f = this.el.flash;
    if (!f) return;
    f.classList.remove('go');
    void f.offsetWidth;
    f.classList.add('go');
  }
  _flashSoft() {
    if (!sfx || !sfx.master) return;
    // a tiny early lock tick; the full orange takeover happens at CAP_LOCK_AT
    sfx.captureCue('tick');
  }
  _applyTarget() {
    if (!state.picked) return;
    const lat = state.picked.lat;
    const lon = state.picked.lon;
    const ground = haversineKm(this.origin.lat, this.origin.lon, lat, lon);
    const p1 = this.origin.lat * Math.PI / 180;
    const p2 = lat * Math.PI / 180;
    const dl = (lon - this.origin.lon) * Math.PI / 180;
    const bearing = ((Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) * 180 / Math.PI) + 360) % 360;
    const finalRange = Math.hypot(ground, 402);
    const startRange = Math.max(3775.4, finalRange * 1.6 + 620);
    const seed = Math.abs(Math.sin(lat * 12.9898 + lon * 78.233) * 43758.5453) % 1;
    const code = (100 + seed * 9000).toFixed(1).padStart(6, '0');
    const place = dom.rPlace.textContent || '未知坐标';
    const latin = dom.rPlaceLatin.textContent || '';
    const coord = `${fmtLat(lat)} / ${fmtLon(lon)}`;
    const elv = 18 + ((seed * 57) % 24);
    const snr = 15.5 + ((seed * 9) % 9);
    const mag = 1.6 + ((seed * 7) % 4.5);
    const schoolMatch = focusSchoolAt(lat, lon, place);
    const schoolFocus = !!schoolMatch;
    const kind = (state.picked && state.picked.kind) || 'coord';
    this.target = { lat, lon, ground, bearing, finalRange, startRange, code, place, latin, kind, schoolFocus };
    this._school = schoolMatch;
    // Only draw the priority-campus overlay while this target IS the school (or after the user
    // explicitly presses ★校区). A plain Tianshan target must never carry a school tag/pin.
    this._schoolOverlay = schoolFocus;
    this.el.ground.textContent = `${ground.toFixed(1)} km`;
    this.el.subAz.textContent = `${bearing.toFixed(0)}°`;
    this.el.az.textContent = `${bearing.toFixed(1)}°`;
    this.el.elv.textContent = `${elv.toFixed(1)}°`;
    this.el.snr.textContent = `+${snr.toFixed(1)} dB`;
    this.el.mag.textContent = `${mag.toFixed(2)}×`;
    this.el.snrTag.textContent = `SNR +${snr.toFixed(1)} dB`;
    this.el.azBar.style.width = `${clamp(12 + bearing / 360 * 84, 12, 96)}%`;
    this.el.elvBar.style.width = `${clamp(elv / 78 * 100, 18, 94)}%`;
    this.el.snrBar.style.width = `${clamp(snr * 2.8, 22, 94)}%`;
    this.el.magBar.style.width = `${clamp(mag * 16, 20, 92)}%`;
    this.el.lockCode.textContent = `TGT // ${code}`;
    this.el.mCode.textContent = code;
    this.el.lockId.textContent = code;
    this.el.lockName.textContent = place;
    this.el.lockCoord.textContent = coord;
    this.el.boxLabel.textContent = `TGT // ${place}`;
    this.el.mTarget.textContent = `TGT · ${place}${latin ? ' / ' + latin : ''} · ${coord} · ${dom.rRegion.textContent || ''}`;
    this.el.range.textContent = startRange.toFixed(1);
    this.el.mRange.textContent = startRange.toFixed(1);
  }
  layout() {
    if (!this.root || this.root.hidden) return;
    const rect = dom.gl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const sx = rect.width / W;
    const sy = rect.height / H;
    const gx = rect.left + 640 * sx;
    const gy = rect.top + CENTER_Y * sy;
    const r = BASE_R * state.zoom * sx;
    this.v = { rect, sx, sy, gx, gy, r, vw: window.innerWidth, vh: window.innerHeight };
    this.root.style.setProperty('--sgx', `${gx.toFixed(1)}px`);
    this.root.style.setProperty('--sgy', `${gy.toFixed(1)}px`);
    this.root.style.setProperty('--sgr', `${r.toFixed(1)}px`);
    this.el.svg.setAttribute('viewBox', `0 0 ${this.v.vw} ${this.v.vh}`);
    this._planarKey = '';
    this._planarBase = null;
    if (this.live && this._canPlanar()) {
      const fit = this._liveFitZ();
      this.live.fit = fit;
      this.live.minZ = Math.max(2, fit - 0.6);
      if (!this.live.moved) {
        this.live.lat = this.target.lat; this.live.lon = this.target.lon;
        this.live.z = fit;
      } else {
        this.live.z = clamp(this.live.z, this.live.minZ, this.live.maxZ);
      }
      this._livePrefetch();
    }
    this._reticle();
    this._placeBracket(0);
  }
  _reticle() {
    const { gx, gy, r, vw, vh } = this.v;
    const polar = (ang, rad) => {
      const a = (ang - 90) * Math.PI / 180;
      return [gx + Math.cos(a) * rad, gy + Math.sin(a) * rad];
    };
    const arc = (rad, a0, a1, cls) => {
      const p0 = polar(a0, rad);
      const p1 = polar(a1, rad);
      const large = a1 - a0 > 180 ? 1 : 0;
      return `<path d="M${p0[0].toFixed(1)} ${p0[1].toFixed(1)} A${rad.toFixed(1)} ${rad.toFixed(1)} 0 ${large} 1 ${p1[0].toFixed(1)} ${p1[1].toFixed(1)}" class="${cls}"/>`;
    };
    const r1 = r * 1.35;
    const r2 = r * 1.12;
    let s = '';
    s += `<circle cx="${gx.toFixed(1)}" cy="${gy.toFixed(1)}" r="${r1.toFixed(1)}" class="sg-line"/>`;
    s += `<circle cx="${gx.toFixed(1)}" cy="${gy.toFixed(1)}" r="${r2.toFixed(1)}" class="sg-line-soft"/>`;
    s += `<circle cx="${gx.toFixed(1)}" cy="${gy.toFixed(1)}" r="${(r * 1.055).toFixed(1)}" class="sg-line-hot" opacity=".38"/>`;
    for (let i = 0; i < 120; i++) {
      const ang = i * 3;
      const a = (ang - 90) * Math.PI / 180;
      const major = i % 10 === 0;
      const mid = i % 5 === 0;
      const len = major ? 13 : mid ? 7 : 3.5;
      const x0 = gx + Math.cos(a) * r1;
      const y0 = gy + Math.sin(a) * r1;
      const x1 = gx + Math.cos(a) * (r1 + len);
      const y1 = gy + Math.sin(a) * (r1 + len);
      s += `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" class="${major ? 'sg-tick sg-tick-major' : 'sg-tick'}"/>`;
    }
    let rotA = '';
    [[0, 24], [39, 55], [76, 98], [111, 124], [153, 181], [205, 227], [240, 255], [283, 311], [331, 346]].forEach(([a0, a1], i) => {
      rotA += arc(r1 + 19, a0, a1, i % 3 === 2 ? 'sg-arc-thin' : 'sg-arc');
    });
    s += `<g class="sg-rot-a">${rotA}</g>`;
    let rotB = '';
    [[8, 40], [86, 122], [146, 178], [236, 258]].forEach(([a0, a1]) => { rotB += arc(r * 1.225, a0, a1, 'sg-arc-thin'); });
    s += `<g class="sg-rot-b">${rotB}</g>`;
    const cx0 = gx - r1 - 22, cx1 = gx + r1 + 22, cy0 = gy - r1 - 22, cy1 = gy + r1 + 22;
    s += `<line x1="${Math.max(0, cx0).toFixed(1)}" y1="${gy.toFixed(1)}" x2="${(gx - r2).toFixed(1)}" y2="${gy.toFixed(1)}" class="sg-line-soft" opacity="${gx - r1 - 22 < 0 ? 0 : 1}"/>`;
    s += `<line x1="${(gx + r2).toFixed(1)}" y1="${gy.toFixed(1)}" x2="${Math.min(vw, cx1).toFixed(1)}" y2="${gy.toFixed(1)}" class="sg-line-soft"/>`;
    s += `<line x1="${gx.toFixed(1)}" y1="${Math.max(0, cy0).toFixed(1)}" x2="${gx.toFixed(1)}" y2="${(gy - r2).toFixed(1)}" class="sg-line-soft"/>`;
    s += `<line x1="${gx.toFixed(1)}" y1="${(gy + r2).toFixed(1)}" x2="${gx.toFixed(1)}" y2="${Math.min(vh, cy1).toFixed(1)}" class="sg-line-soft"/>`;
    s += `<circle cx="${gx.toFixed(1)}" cy="${gy.toFixed(1)}" r="13" class="sg-line-hot" opacity=".5"/>`;
    s += `<path d="M${(gx - 8).toFixed(1)} ${gy.toFixed(1)}H${(gx + 8).toFixed(1)} M${gx.toFixed(1)} ${(gy - 8).toFixed(1)}V${(gy + 8).toFixed(1)}" class="sg-cross"/>`;
    if (vw > 760) {
      [['000', 0], ['090', 90], ['180', 180], ['270', 270]].forEach(([txt, ang]) => {
        const [lx, ly] = polar(ang, r1 - 16);
        s += `<text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="middle" class="sg-label">${txt}</text>`;
      });
    }
    this.el.svg.innerHTML = s;
    this.el.rotA = this.el.svg.querySelector('.sg-rot-a');
    this.el.rotB = this.el.svg.querySelector('.sg-rot-b');
  }
  _projectTarget() {
    if (!this.v) return { x: 0, y: 0, front: false };
    const v = latLonToLocalDir(this.target.lat, this.target.lon, new THREE.Vector3())
      .applyQuaternion(earthGroup.quaternion)
      .multiplyScalar(BASE_R * state.zoom);
    const r = this.v.rect;
    return {
      x: r.left + ((640 + v.x) / W) * r.width,
      y: r.top + ((CENTER_Y - v.y) / H) * r.height,
      front: v.z > 0.02,
    };
  }
  _placeBracket(t) {
    if (!this.el || !this.el.lockBox) return;
    const p = this._projectTarget();
    const show = !!this.v && p.front && t > 0.35 && !this.root.classList.contains('planar');
    this.el.lockBox.classList.toggle('show', show);
    if (!show) return;
    this.el.lockBox.style.transform = `translate(calc(${p.x.toFixed(1)}px - 50%), calc(${p.y.toFixed(1)}px - 50%))`;
    this.el.lockBox.classList.toggle('flip', p.x > this.v.vw - 230);
  }
  _rr(ctx, x, y, w, h, r) {
    const q = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + q, y);
    ctx.arcTo(x + w, y, x + w, y + h, q);
    ctx.arcTo(x + w, y + h, x, y + h, q);
    ctx.arcTo(x, y + h, x, y, q);
    ctx.arcTo(x, y, x + w, y, q);
    ctx.closePath();
  }
  // ─── 实时瓦片平面地图：真缩放 / 平移（OSM ZXY tiles，失败时退回烘焙底图） ───
  _plateRect() {
    if (!this.v) return null;
    const vw = this.v.vw, vh = this.v.vh, mobile = vw <= 760;
    const cx = this.v.gx, cy = this.v.gy;
    const sideLimit = mobile ? 10 : Math.min(360, clamp(vw * 0.247, 270, 360));
    const halfW = Math.max(120, Math.min(cx - sideLimit, vw - cx - sideLimit, 360));
    const topLim = mobile ? 62 : 78, botLim = mobile ? 136 : 78;
    const halfH = Math.max(140, Math.min(cy - topLim, vh - botLim - cy));
    return { vw, vh, mobile, cx, cy, halfW, halfH, x0: cx - halfW, y0: cy - halfH, w: halfW * 2, h: halfH * 2 };
  }
  _liveStart() {
    if (!this._canPlanar() || !this.v) { this.live = null; return; }
    const fit = this._liveFitZ();
    const sf = !!this.target.schoolFocus;
    const S = sf && this._school ? this._school : null;
    this.live = {
      fit, z: S ? this._liveSchoolZ(S) : fit, lat: S ? S.lat : this.target.lat, lon: S ? S.lon : this.target.lon,
      minZ: Math.max(2, fit - 0.6), maxZ: 17.2,
      pointers: new Map(), drag: null, pinch: null, moved: sf, core: false,
      ok: 0, err: 0, loading: 0, failed: false, failedAt: 0,
      originKey: `${this.target.lat.toFixed(4)},${this.target.lon.toFixed(4)}`,
    };
    if (this.el && this.el.mapCtl) {
      this.el.mapCtl.classList.remove('off');
      if (this.el.zoomSchool) {
        const showSchool = !!S || this._inUrumqi();
        this.el.zoomSchool.style.display = showSchool ? '' : 'none';
        this.el.zoomSchool.title = S ? `聚焦 ${S.name}（S）` : `聚焦重点校区：${FOCUS_SCHOOL.name}（S）`;
      }
    }
    this._livePrefetch();
  }
  _schoolForButton() {
    if (this.target && this.target.schoolFocus && this._school) return this._school;
    if (this._inUrumqi()) return FOCUS_SCHOOL;
    return null;
  }
  _liveSchoolZ(S = this._school || FOCUS_SCHOOL) {
    const r = this._plateRect(); if (!r) return 15.2;
    let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
    for (const [lon, lat] of S.campus) {
      minLon = Math.min(minLon, lon); maxLon = Math.max(maxLon, lon);
      minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
    }
    const dx = Math.max(0.0001, (maxLon - minLon) * Math.cos(S.lat * Math.PI / 180));
    const dy = Math.max(0.0001, maxLat - minLat);
    const scale = Math.min((r.w * 0.46) / dx, (r.h * 0.44) / dy, 330 / dx);
    return clamp(Math.log2(scale * 360 / 256), 10, 15.95);
  }
  _liveSchoolFocus() {
    const S = this._schoolForButton();
    const L = this.live; if (!L || !this._liveWake()) return;
    if (!S) return;
    this._school = S;
    this._schoolOverlay = true;
    L.lat = S.lat; L.lon = S.lon; L.z = this._liveSchoolZ(S);
    L.moved = true; L.core = false;
    if (this.el && this.el.planarCanvas) { L.pointers.clear(); L.drag = null; L.pinch = null; }
  }
  _liveFit() {
    const L = this.live; if (!L || !this._liveWake()) return;
    L.lat = this.target.lat; L.lon = this.target.lon; L.z = L.fit;
    L.moved = false; L.core = false;
    if (this.el && this.el.planarCanvas) { L.pointers.clear(); L.drag = null; L.pinch = null; }
  }
  _liveFitZ() {
    const r = this._plateRect();
    if (!r || !this._canPlanar()) return 10.5;
    const lat0 = this.target.lat, lon0 = this.target.lon;
    if (this._inUrumqi() && URUMQI_FEATURES.length) {
      const cosLat = Math.max(0.2, Math.cos(lat0 * Math.PI / 180));
      let dx = 0, dy = 0;
      for (const f of URUMQI_FEATURES) {
        const rings = f && f.geometry && f.geometry.coordinates;
        if (!rings) continue;
        for (const poly of rings) for (const ring of poly) for (const pt of ring) {
          dx = Math.max(dx, Math.abs(pt[0] - lon0));
          dy = Math.max(dy, Math.abs(pt[1] - lat0));
        }
      }
      const scale = Math.max(24, Math.min((r.halfW - 22) / Math.max(0.001, dx * cosLat), (r.halfH - 42) / Math.max(0.001, dy)));
      return clamp(Math.log2(scale * cosLat * 360 / 256), 2, 16);
    }
    // Generic locations: choose a legible regional frame by place type. A city
    // shows its metropolitan area, a country its whole outline, a sea its basin.
    const kind = (this.target && this.target.kind) || 'coord';
    const byKind = { country: 6.0, city: 10.8, district: 11.4, landmark: 11.8, school: 11.2, sea: 5.2, coord: 12.0 };
    const base = Object.prototype.hasOwnProperty.call(byKind, kind) ? byKind[kind] : 12.0;
    const fitAdj = Math.log2(Math.max(0.62, Math.min(1.18, Math.min(r.halfW / 330, r.halfH / 300))));
    return clamp(base + fitAdj, 2, 16);
  }
  _liveTilesIn(x0, y0, w, h) {
    const L = this.live; if (!L || !this.v) return [];
    const cx = this.v.gx, cy = this.v.gy;
    const dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth <= 760 ? 1.5 : 2);
    const world = 256 * Math.pow(2, L.z);
    const cX = liveLonToX(L.lon), cY = liveLatToY(L.lat);
    const tz = liveLabelTileZoom(L.z, dpr);
    const n = Math.pow(2, tz);
    const tx0 = Math.max(0, Math.floor((cX + (x0 - cx) / world) * n));
    const tx1 = Math.min(n - 1, Math.floor((cX + (x0 + w - cx) / world) * n));
    const ty0 = Math.max(0, Math.floor((cY + (y0 - cy) / world) * n));
    const ty1 = Math.min(n - 1, Math.floor((cY + (y0 + h - cy) / world) * n));
    const out = [];
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) out.push({ tx, ty, rec: this._liveTile(tz, tx, ty) });
    return out;
  }
  _livePrefetch() { this._liveTilesIn(0, 0, this.v.vw, this.v.vh); }
  _liveTile(tz, tx, ty) {
    const key = `${tz}/${tx}/${ty}`;
    let rec = LIVE_TILE_CACHE.get(key);
    if (rec) {
      if (rec.status === 'err' && performance.now() - rec.t > 12000) { LIVE_TILE_CACHE.delete(key); rec = null; }
      else return rec;
    }
    rec = { status: 'loading', img: new Image(), tinted: null, t: performance.now() };
    rec.img.decoding = 'async';
    if (liveTileUrl(tz, tx, ty).startsWith('https://tile.openstreetmap.de/')) rec.img.crossOrigin = 'anonymous';
    rec.img.onload = () => {
      if (rec.status !== 'loading') return;
      rec.tinted = this._tintTile(rec.img);
      rec.status = 'ok';
    };
    rec.img.onerror = () => { rec.status = 'err'; rec.t = performance.now(); };
    rec.img.src = liveTileUrl(tz, tx, ty);
    LIVE_TILE_CACHE.set(key, rec);
    setTimeout(() => { if (rec.status === 'loading') { rec.status = 'err'; rec.t = performance.now(); } }, 12000);
    return rec;
  }
  _tintTile(img) {
    try {
      const c = document.createElement('canvas'); c.width = 256; c.height = 256;
      const g = c.getContext('2d'); if (!g) return img;
      if (liveCanvasFilterOK()) {
        g.filter = 'grayscale(1) invert(1) sepia(1) saturate(2.4) hue-rotate(-16deg) brightness(1.02) contrast(1.25)';
        g.drawImage(img, 0, 0, 256, 256);
        return c;
      }
      // Safari/WebKit without ctx.filter: luminance → amber ramp, same palette intent
      g.drawImage(img, 0, 0, 256, 256);
      const id = g.getImageData(0, 0, 256, 256), d = id.data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const lum = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
        const v = 1 - lum;
        d[i] = clamp((((1.139 * v * 1.02) - 0.5) * 1.25 + 0.5) * 255, 0, 255);
        d[i + 1] = clamp((((0.875 * v * 1.02) - 0.5) * 1.25 + 0.5) * 255, 0, 255);
        d[i + 2] = clamp((((0.443 * v * 1.02) - 0.5) * 1.25 + 0.5) * 255, 0, 255);
      }
      g.putImageData(id, 0, 0);
      return c;
    } catch (e) { return img; }
  }
  _liveZoomAt(newZ, px, py) {
    const L = this.live; if (!L || !this.v || !this._liveWake()) return;
    const z2 = clamp(newZ, L.minZ, L.maxZ);
    if (Math.abs(z2 - L.z) < 1e-4) return;
    const w0 = 256 * Math.pow(2, L.z), w1 = 256 * Math.pow(2, z2);
    const cX = liveLonToX(L.lon), cY = liveLatToY(L.lat);
    const nx = cX + (px - this.v.gx) / w0 - (px - this.v.gx) / w1;
    const ny = cY + (py - this.v.gy) / w0 - (py - this.v.gy) / w1;
    L.z = z2;
    L.lon = clamp(liveXToLon(nx), -179.99, 179.99);
    L.lat = clamp(liveYToLat(ny), -84, 84);
    L.moved = true; L.core = false;
  }
  _liveZoomStep(d) {
    const L = this.live; if (!L || !this.v || !this._liveWake()) return;
    this._liveZoomAt(L.z + d, this.v.gx, this.v.gy);
  }
  _liveReset() {
    const L = this.live; if (!L || !this._liveWake()) return;
    if (this.target.schoolFocus) { this._liveSchoolFocus(); return; }
    L.lat = this.target.lat; L.lon = this.target.lon; L.z = L.fit; L.moved = false; L.core = false;
    if (this.el && this.el.planarCanvas) { L.pointers.clear(); L.drag = null; L.pinch = null; }
  }
  _liveCore() {
    const L = this.live; if (!L || !this._liveWake()) return;
    if (this._inUrumqi()) { L.lat = 43.815; L.lon = 87.60; L.z = Math.min(L.maxZ, Math.max(12.25, L.fit + 3.2)); }
    else { L.lat = this.target.lat; L.lon = this.target.lon; L.z = clamp(Math.max(12.8, L.fit + 3.0), L.minZ, L.maxZ); }
    L.moved = true; L.core = true;
  }
  _liveWake() {
    const L = this.live; if (!L) return false;
    if (!L.failed) return true;
    if (performance.now() - (L.failedAt || 0) < 450) return false;
    this._liveRetry();
    return true;
  }
  _liveRetry() {
    const L = this.live; if (!L) return;
    for (const [k, rec] of LIVE_TILE_CACHE) if (rec.status === 'err') LIVE_TILE_CACHE.delete(k);
    L.failed = false; L.failedAt = 0; L.err = 0;
  }
  _liveReady() {
    return !!(this.active && this.v && this.live && this._liveWake() && this.root.classList.contains('planar'));
  }
  _liveInPlate(e) {
    const r = this._plateRect(); if (!r) return false;
    return e.clientX >= r.x0 && e.clientX <= r.x0 + r.w && e.clientY >= r.y0 && e.clientY <= r.y0 + r.h;
  }
  _bindLiveControls() {
    const c = this.el && this.el.planarCanvas; if (!c) return;
    c.addEventListener('wheel', (e) => this._liveWheel(e), { passive: false });
    c.addEventListener('pointerdown', (e) => this._liveDown(e));
    c.addEventListener('pointermove', (e) => this._liveMove(e));
    c.addEventListener('pointerup', (e) => this._liveUp(e));
    c.addEventListener('pointercancel', (e) => this._liveUp(e));
    c.addEventListener('dblclick', (e) => this._liveDbl(e));
  }
  _liveWheel(e) {
    if (!this._liveReady() || !this._liveInPlate(e)) return;
    e.preventDefault();
    const L = this.live;
    const dy = e.deltaY * (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 400 : 1);
    this._liveZoomAt(L.z + clamp(-dy * 0.0017, -1.2, 1.2), e.clientX, e.clientY);
  }
  _liveDown(e) {
    if (!this._liveReady() || !this._liveInPlate(e)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const L = this.live;
    const hit = this._schoolHit;
    if (hit && e.clientX >= hit.x && e.clientX <= hit.x + hit.w && e.clientY >= hit.y && e.clientY <= hit.y + hit.h) {
      e.preventDefault(); this._liveSchoolFocus(); return;
    }
    if (hit && !hit.big && Math.hypot(e.clientX - hit.ax, e.clientY - hit.ay) <= 17) {
      e.preventDefault(); this._liveSchoolFocus(); return;
    }
    e.preventDefault();
    try { this.el.planarCanvas.setPointerCapture(e.pointerId); } catch (err) {}
    L.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const ids = [...L.pointers.keys()];
    if (ids.length === 1) {
      const p = L.pointers.get(e.pointerId);
      L.drag = { id: e.pointerId, sx: p.x, sy: p.y, lon: L.lon, lat: L.lat }; L.pinch = null;
    } else if (ids.length === 2) {
      const a = L.pointers.get(ids[0]), b = L.pointers.get(ids[1]);
      L.pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, z0: L.z, lon: L.lon, lat: L.lat };
      L.drag = null;
    }
  }
  _liveMove(e) {
    const L = this.live; if (!L || !L.pointers.has(e.pointerId)) return;
    const p = L.pointers.get(e.pointerId); p.x = e.clientX; p.y = e.clientY;
    if (L.pinch && L.pointers.size >= 2) {
      e.preventDefault();
      const pts = [...L.pointers.values()].slice(0, 2);
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2, q = L.pinch;
      const w0 = 256 * Math.pow(2, q.z0);
      L.z = q.z0; L.lon = q.lon; L.lat = q.lat;
      const nx = liveLonToX(q.lon) + (mx - q.mx) / w0, ny = liveLatToY(q.lat) + (my - q.my) / w0;
      L.lon = clamp(liveXToLon(nx), -179.99, 179.99);
      L.lat = clamp(liveYToLat(ny), -84, 84);
      this._liveZoomAt(q.z0 + Math.log2(d / q.d0), mx, my);
      L.moved = true;
    } else if (L.drag && L.drag.id === e.pointerId) {
      const dx = e.clientX - L.drag.sx, dy = e.clientY - L.drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 1) {
        e.preventDefault();
        const world = 256 * Math.pow(2, L.z);
        L.lon = clamp(liveXToLon(liveLonToX(L.drag.lon) - dx / world), -179.99, 179.99);
        L.lat = clamp(liveYToLat(liveLatToY(L.drag.lat) - dy / world), -84, 84);
        L.moved = true; L.core = false;
      }
    }
  }
  _liveUp(e) {
    const L = this.live; if (!L) return;
    L.pointers.delete(e.pointerId);
    try { this.el.planarCanvas.releasePointerCapture(e.pointerId); } catch (err) {}
    const rest = [...L.pointers.entries()];
    if (!rest.length) { L.drag = null; L.pinch = null; }
    else if (rest.length === 1) {
      const [id, p] = rest[0];
      L.pinch = null; L.drag = { id, sx: p.x, sy: p.y, lon: L.lon, lat: L.lat };
    } else {
      const a = rest[0][1], b = rest[1][1];
      L.pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, z0: L.z, lon: L.lon, lat: L.lat };
      L.drag = null;
    }
  }
  _liveDbl(e) {
    if (!this._liveReady() || !this._liveInPlate(e)) return;
    e.preventDefault();
    this._liveZoomAt(this.live.z + 0.85, e.clientX, e.clientY);
  }
  liveKey(k) {
    if (!this._liveReady()) return false;
    if (k === '+' || k === '=') { this._liveZoomStep(0.9); return true; }
    if (k === '-' || k === '_') { this._liveZoomStep(-0.9); return true; }
    if (k === '0') { this._liveReset(); return true; }
    if (k === 'f') { this._liveFit(); return true; }
    if (k === 's') { if (!this._schoolForButton()) return false; this._liveSchoolFocus(); return true; }
    return false;
  }
  // Hand-drawn priority campus overlay. The parcel and running track are real
  // OSM geometry (see FOCUS_SCHOOL); the tile server itself has no name tag
  // for the school, so the label, highlight and framing are rendered here.
  _drawSchoolFocus(ctx, t, o) {
    this._schoolHit = null;
    const { x0, y0, w, h, cx, cy, mobile, sx, sy } = o;
    const S = o.school || this._school || FOCUS_SCHOOL;
    const TAU = Math.PI * 2;
    const pts = S.campus.map(([lon, lat]) => [sx(lon), sy(lat)]);
    let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
    for (const [X, Y] of pts) {
      if (X < bx0) bx0 = X; if (X > bx1) bx1 = X;
      if (Y < by0) by0 = Y; if (Y > by1) by1 = Y;
    }
    if (bx1 < x0 + 2 || bx0 > x0 + w - 2 || by1 < y0 + 2 || by0 > y0 + h - 2) return;
    const bw = bx1 - bx0, bh = by1 - by0;
    const big = bw > 26 && bh > 26;
    const ax = sx(S.lon), ay = sy(S.lat);
    const trace = (arr) => {
      ctx.beginPath();
      arr.forEach(([X, Y], i) => { if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); });
      ctx.closePath();
    };
    if (big) {
      // soft aura behind the school grounds
      const g0 = ctx.createRadialGradient(ax, (by0 + by1) / 2, 0, ax, (by0 + by1) / 2, Math.max(bw, bh) * 0.95);
      g0.addColorStop(0, 'rgba(255,178,86,.16)');
      g0.addColorStop(0.55, 'rgba(255,158,66,.07)');
      g0.addColorStop(1, 'rgba(255,158,66,0)');
      ctx.fillStyle = g0;
      ctx.beginPath(); ctx.arc(ax, (by0 + by1) / 2, Math.max(bw, bh) * 0.95, 0, TAU); ctx.fill();
      // parcel fill
      trace(pts);
      const g1 = ctx.createLinearGradient(bx0, by0, bx1, by1);
      g1.addColorStop(0, 'rgba(255,205,126,.23)');
      g1.addColorStop(0.48, 'rgba(255,164,72,.08)');
      g1.addColorStop(1, 'rgba(255,216,146,.21)');
      ctx.fillStyle = g1; ctx.fill();
      // moving diagonal hatch, clipped to the real parcel outline
      ctx.save(); trace(pts); ctx.clip();
      ctx.strokeStyle = 'rgba(255,222,160,.115)'; ctx.lineWidth = 1;
      const step = mobile ? 10 : 13;
      const off = (t * 8) % step;
      for (let d = -bh - step; d < bw + bh + step * 2; d += step) {
        const X = bx0 + d + off;
        ctx.beginPath(); ctx.moveTo(X, by0); ctx.lineTo(X + bh, by1); ctx.stroke();
      }
      ctx.restore();
      // real sports pitches / running tracks (OSM leisure=pitch)
      const tracks = S.tracks || (S.track ? [S.track] : []);
      for (const track of tracks) {
        const tr = track.map(([lon, lat]) => [sx(lon), sy(lat)]);
        trace(tr);
        ctx.save();
        ctx.fillStyle = 'rgba(255,228,166,.15)'; ctx.fill();
        ctx.shadowColor = 'rgba(255,168,78,.95)'; ctx.shadowBlur = 8;
        ctx.strokeStyle = 'rgba(255,242,206,.95)'; ctx.lineWidth = mobile ? 1 : 1.3; ctx.stroke();
        ctx.restore();
      }
      // campus boundary: warm glow + moving dashed hairline
      ctx.save(); trace(pts); ctx.lineJoin = 'round';
      ctx.shadowColor = 'rgba(255,152,56,.95)'; ctx.shadowBlur = 15;
      ctx.strokeStyle = 'rgba(255,216,152,.94)'; ctx.lineWidth = mobile ? 1.4 : 1.8; ctx.stroke();
      ctx.restore();
      ctx.save(); trace(pts); ctx.lineJoin = 'round';
      ctx.setLineDash(mobile ? [4, 4] : [7, 5]); ctx.lineDashOffset = -t * 14;
      ctx.strokeStyle = 'rgba(255,246,220,.95)'; ctx.lineWidth = mobile ? 1.1 : 1.4; ctx.stroke();
      ctx.restore();
      // bounding brackets hugging the parcel corners
      const pad = clamp(Math.min(bw, bh) * 0.075, 6, 16);
      const qx = bx0 - pad, qy = by0 - pad, qw = bw + pad * 2, qh = bh + pad * 2;
      if (qx > x0 + 4 && qy > y0 + 40 && qx + qw < x0 + w - 4 && qy + qh < y0 + h - 30) {
        const cl = clamp(Math.min(qw, qh) * 0.16, 8, 18);
        ctx.save();
        ctx.strokeStyle = 'rgba(255,204,134,.95)'; ctx.lineWidth = mobile ? 1.5 : 2;
        ctx.shadowColor = 'rgba(255,150,62,.9)'; ctx.shadowBlur = 7;
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([ux, uy]) => {
          const X = ux < 0 ? qx : qx + qw, Y = uy < 0 ? qy : qy + qh;
          ctx.beginPath(); ctx.moveTo(X - ux * cl, Y); ctx.lineTo(X, Y); ctx.lineTo(X, Y - uy * cl); ctx.stroke();
        });
        ctx.restore();
      }
    } else {
      // far view: compact pulsing diamond pin so the school stays discoverable
      const r = mobile ? 10 : 13;
      const g = ctx.createRadialGradient(ax, ay, 0, ax, ay, r * 2.6);
      g.addColorStop(0, 'rgba(255,206,122,.42)');
      g.addColorStop(0.4, 'rgba(255,164,72,.14)');
      g.addColorStop(1, 'rgba(255,164,72,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(ax, ay, r * 2.6, 0, TAU); ctx.fill();
      const pulse = (t * 0.72) % 1;
      ctx.strokeStyle = `rgba(255,218,156,${(0.6 * (1 - pulse)).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(ax, ay, r + pulse * r * 1.8, 0, TAU); ctx.stroke();
      ctx.save(); ctx.translate(ax, ay); ctx.rotate(Math.PI / 4);
      ctx.shadowColor = 'rgba(255,154,62,.95)'; ctx.shadowBlur = 10;
      ctx.fillStyle = 'rgba(255,198,108,.97)'; ctx.fillRect(-r * 0.46, -r * 0.46, r * 0.92, r * 0.92);
      ctx.restore();
      ctx.fillStyle = 'rgba(20,10,3,.95)';
      ctx.beginPath(); ctx.arc(ax, ay, r * 0.22, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,238,196,.95)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(ax, ay, r * 0.66, 0, TAU); ctx.stroke();
    }

    // ---------- floating name plate (never covers the campus itself) ----------
    // Desktop name plates are larger and fade down only when the map frame is narrow.
    const fs = mobile ? 1 : clamp(w / 700, 0.84, 1);
    const nameSz = mobile ? 12.2 : 20 * fs;
    const enSz = mobile ? 6.5 : 9.6 * fs;
    const tagSz = mobile ? 6.6 : 9.2 * fs;
    const addrSz = mobile ? 6.5 : 9.6 * fs;
    const tagTxt = mobile ? '★ 重点校区' : '★ 重点校区 / PRIORITY CAMPUS';
    const addrTxt = mobile ? (S.shortAddr || S.address) : S.address;
    const enTxt = mobile ? S.enShort : S.en;
    ctx.save();
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = `700 ${nameSz}px ${PLANAR_CN}`;
    const nameW = ctx.measureText(S.name).width;
    ctx.font = `600 ${enSz}px ${PLANAR_MONO}`;
    const enW = ctx.measureText(enTxt).width;
    ctx.font = `700 ${tagSz}px ${PLANAR_CN}`;
    const tagW = ctx.measureText(tagTxt).width;
    ctx.font = `500 ${addrSz}px ${PLANAR_CN}`;
    const addrW = ctx.measureText(addrTxt).width;
    const padX = mobile ? 14 : 16;
    const bw2 = Math.min(w - 20, Math.ceil(Math.max(nameW + 4, enW + 4, tagW + addrW + 14) + padX * 2));
    const bh2 = mobile ? 50 : Math.round(76 * fs);
    const metaTop = mobile ? 13.5 : 19.5 * fs;
    const nameTop = mobile ? 28.5 : 43 * fs;
    const enTop = mobile ? 41 : 62 * fs;
    let lx = clamp((big ? (bx0 + bx1) / 2 : ax) - bw2 / 2, x0 + 10, x0 + w - bw2 - 10);
    let ly, below = false;
    if (big) {
      ly = by0 - bh2 - 18;
      if (ly < y0 + 40) {
        below = true; ly = by1 + 14;
        if (ly + bh2 > y0 + h - 28) ly = y0 + 40;
      }
    } else {
      ly = ay - bh2 - 24;
      if (ly < y0 + 38) {
        below = true; ly = ay + 22;
        if (ly + bh2 > y0 + h - 28) ly = y0 + 38;
      }
    }
    const midX = clamp((bx0 + bx1) / 2, lx + 16, lx + bw2 - 16);
    const anchorX = big ? clamp(midX, bx0 + 4, bx1 - 4) : ax;
    const anchorY = big ? (below ? by1 : by0) : ay;
    const leadY = below ? ly : ly + bh2;
    // leader line + anchor dot
    ctx.strokeStyle = 'rgba(255,210,144,.88)'; ctx.lineWidth = 1; ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(anchorX, leadY); ctx.lineTo(anchorX, anchorY); ctx.stroke();
    ctx.fillStyle = 'rgba(255,232,184,.96)';
    ctx.beginPath(); ctx.arc(anchorX, anchorY, 2.1, 0, TAU); ctx.fill();
    // chamfered dark plate
    const cut = mobile ? 6 : 8;
    const card = () => {
      ctx.beginPath();
      ctx.moveTo(lx + cut, ly); ctx.lineTo(lx + bw2, ly);
      ctx.lineTo(lx + bw2, ly + bh2 - cut); ctx.lineTo(lx + bw2 - cut, ly + bh2);
      ctx.lineTo(lx, ly + bh2); ctx.lineTo(lx, ly + cut); ctx.closePath();
    };
    ctx.save(); card(); ctx.shadowColor = 'rgba(0,0,0,.62)'; ctx.shadowBlur = 15; ctx.shadowOffsetY = 4;
    ctx.fillStyle = 'rgba(10,6,3,.93)'; ctx.fill(); ctx.restore();
    card(); ctx.fillStyle = 'rgba(24,13,5,.62)'; ctx.fill();
    card(); ctx.strokeStyle = 'rgba(255,200,130,.9)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = 'rgba(255,188,102,.96)'; ctx.fillRect(lx + 1.5, ly + cut + 3, 2.5, bh2 - cut * 2 - 3);
    ctx.strokeStyle = 'rgba(255,236,196,.95)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(lx + bw2 - 9, ly + 1); ctx.lineTo(lx + bw2 - 1, ly + 1); ctx.lineTo(lx + bw2 - 1, ly + 9); ctx.stroke();
    // meta line: tag left, address right
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = `700 ${tagSz}px ${PLANAR_CN}`; ctx.fillStyle = 'rgba(255,202,132,.94)';
    ctx.fillText(tagTxt, lx + padX, ly + metaTop);
    ctx.textAlign = 'right';
    ctx.font = `500 ${addrSz}px ${PLANAR_CN}`; ctx.fillStyle = 'rgba(255,218,170,.74)';
    ctx.fillText(addrTxt, lx + bw2 - (mobile ? 12 : 14), ly + metaTop);
    // name + English line
    ctx.textAlign = 'left';
    ctx.save(); ctx.shadowColor = 'rgba(255,170,78,.55)'; ctx.shadowBlur = 10;
    ctx.font = `700 ${nameSz}px ${PLANAR_CN}`; ctx.fillStyle = '#fff5e2';
    ctx.fillText(S.name, lx + padX, ly + nameTop); ctx.restore();
    ctx.font = `600 ${enSz}px ${PLANAR_MONO}`; ctx.fillStyle = 'rgba(255,210,154,.86)';
    ctx.fillText(enTxt, lx + padX, ly + enTop);
    ctx.restore();
    this._schoolHit = { x: lx, y: ly, w: bw2, h: bh2, ax, ay, big };
    this._drawNearbyPOIs(ctx, t, o, S, this._schoolHit);
  }
  // Nearby landmarks around a priority campus: real OSM/Baidu-verified POIs,
  // projected with the same live or fallback transform as the school itself.
  _drawNearbyPOIs(ctx, t, o, S, hit) {
    if (!S.nearby || !S.nearby.length) return;
    const { x0, y0, w, h, mobile, sx, sy } = o;
    const TAU = Math.PI * 2;
    const placed = [];
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    for (const p of S.nearby) {
      const X = sx(p.lon), Y = sy(p.lat);
      if (X < x0 + 16 || X > x0 + w - 16 || Y < y0 + 48 || Y > y0 + h - 34) continue;
      const dist = haversineKm(S.lat, S.lon, p.lat, p.lon);
      if (mobile && dist > 1.5) continue;
      if (hit && X > hit.x - 8 && X < hit.x + hit.w + 8 && Y > hit.y - 8 && Y < hit.y + hit.h + 8) continue;
      if (X > x0 + w - 176 && Y < y0 + 66) continue;
      const fs = mobile ? 1 : clamp(w / 700, 0.84, 1);
      const zhSz = mobile ? 8.3 : 12.2 * fs, subSz = mobile ? 5.9 : 8.6 * fs;
      const subTxt = `${p.tag} · ${dist.toFixed(1)} km`;
      ctx.font = `700 ${zhSz}px ${PLANAR_CN}`;
      const nw = ctx.measureText(p.zh).width;
      ctx.font = `500 ${subSz}px ${PLANAR_CN}`;
      const sw = ctx.measureText(subTxt).width;
      const bw = Math.min(w - 24, Math.ceil(Math.max(nw, sw) + (mobile ? 18 : 20)));
      const bh = mobile ? 25 : Math.round(36 * fs);
      const align = p.align || 'left';
      let bx = align === 'right' ? X + (p.dx ?? -10) - bw
        : align === 'center' ? X + (p.dx ?? 0) - bw / 2
          : X + (p.dx ?? 10);
      let by = Y + (p.dy ?? 10);
      bx = clamp(bx, x0 + 8, x0 + w - bw - 8);
      by = clamp(by, y0 + 42, y0 + h - 34 - bh);
      if (hit && bx < hit.x + hit.w + 5 && bx + bw > hit.x - 5 && by < hit.y + hit.h + 5 && by + bh > hit.y - 5) continue;
      if (placed.some((r) => bx < r.x + r.w + 4 && bx + bw > r.x - 4 && by < r.y + r.h + 4 && by + bh > r.y - 4)) continue;
      placed.push({ x: bx, y: by, w: bw, h: bh });
      // leader hairline + landmark diamond
      const tx = clamp(X, bx, bx + bw), ty = clamp(Y, by, by + bh);
      ctx.strokeStyle = 'rgba(255,196,124,.5)'; ctx.lineWidth = 1; ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(X, Y); ctx.lineTo(tx, ty); ctx.stroke();
      const pulse = (t * 0.62 + (p.lon * 100) % 1) % 1;
      ctx.strokeStyle = `rgba(255,206,146,${(0.48 * (1 - pulse)).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(X, Y, 4 + pulse * 8, 0, TAU); ctx.stroke();
      ctx.save(); ctx.translate(X, Y); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = 'rgba(255,208,132,.96)'; ctx.fillRect(-2.8, -2.8, 5.6, 5.6); ctx.restore();
      // dark compact pill
      this._rr(ctx, bx, by, bw, bh, 3);
      ctx.fillStyle = 'rgba(9,6,3,.9)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,190,116,.62)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = 'rgba(255,187,102,.92)'; ctx.fillRect(bx + 1, by + 3, 2, bh - 6);
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.font = `700 ${zhSz}px ${PLANAR_CN}`; ctx.fillStyle = '#fff0d8';
      ctx.fillText(p.zh, bx + 9, by + (mobile ? 10.8 : bh * 0.43));
      ctx.font = `500 ${subSz}px ${PLANAR_CN}`; ctx.fillStyle = 'rgba(255,196,128,.76)';
      ctx.fillText(subTxt, bx + 9, by + (mobile ? 20.8 : bh * 0.81));
    }
    ctx.restore();
  }
  // Compact target plate for non-school locations outside Urumqi, so the map
  // always names what the live reticle is locked onto (desktop; phones already
  // have the full mobile readout at the bottom).
  _drawTargetPlate(ctx, t, info) {
    if (!info || info.mobile || info.inU) return;
    if (this._schoolOverlay && this._school) return;
    const target = this.target || {};
    const { x0, y0, w } = info;
    const maxW = Math.min(344, w - 28);
    const fs = clamp(w / 700, 0.84, 1);
    const fitText = (txt, maxW2, font) => {
      ctx.font = font;
      if (ctx.measureText(txt).width <= maxW2) return txt;
      let s = txt;
      while (s.length > 2 && ctx.measureText(s + '…').width > maxW2) s = s.slice(0, -1);
      return s + '…';
    };
    const zhFont = `700 ${18.5 * fs}px ${PLANAR_CN}`, enFont = `600 ${9.4 * fs}px ${PLANAR_MONO}`;
    const zhTxt = fitText(target.place || '未知坐标', maxW - 26, zhFont);
    const enTxt = fitText(String(target.latin || 'WORLD COORDINATE TARGET').toUpperCase(), maxW - 26, enFont);
    const metaFont = `700 ${9 * fs}px ${PLANAR_MONO}`, coordFont = `600 ${10.5 * fs}px ${PLANAR_MONO}`;
    ctx.font = zhFont; const wZh = ctx.measureText(zhTxt).width;
    ctx.font = enFont; const wEn = ctx.measureText(enTxt).width;
    const bw = Math.min(w - 28, Math.ceil(Math.max(wZh, wEn, 232 * fs) + 30));
    const bh = 92 * fs, bx = x0 + 14, by = y0 + 52, cut = 8;
    ctx.save();
    const card = () => {
      ctx.beginPath();
      ctx.moveTo(bx + cut, by); ctx.lineTo(bx + bw, by);
      ctx.lineTo(bx + bw, by + bh - cut); ctx.lineTo(bx + bw - cut, by + bh);
      ctx.lineTo(bx, by + bh); ctx.lineTo(bx, by + cut); ctx.closePath();
    };
    ctx.save(); card(); ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 4;
    ctx.fillStyle = 'rgba(9,6,3,.9)'; ctx.fill(); ctx.restore();
    card(); ctx.fillStyle = 'rgba(23,13,6,.58)'; ctx.fill();
    card(); ctx.strokeStyle = 'rgba(255,194,124,.74)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = 'rgba(255,187,102,.96)'; ctx.fillRect(bx + 1.5, by + cut + 2, 3, bh - cut * 2 - 2);
    ctx.strokeStyle = 'rgba(255,236,196,.9)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(bx + bw - 8, by + 1); ctx.lineTo(bx + bw - 1, by + 1); ctx.lineTo(bx + bw - 1, by + 8); ctx.stroke();
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    const blink = 0.62 + 0.36 * (0.5 + 0.5 * Math.sin(t * 4.6));
    ctx.fillStyle = `rgba(255,188,104,${blink.toFixed(3)})`;
    ctx.beginPath(); ctx.arc(bx + 16, by + 17 * fs, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.font = metaFont; ctx.fillStyle = 'rgba(255,202,134,.94)';
    ctx.fillText('TARGET LOCKED · 目标锁定', bx + 25, by + 20.5 * fs);
    ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,202,134,.58)';
    ctx.fillText('WGS 84', bx + bw - 14, by + 20.5 * fs);
    ctx.textAlign = 'left';
    ctx.font = zhFont; ctx.fillStyle = '#fff3df';
    ctx.fillText(zhTxt, bx + 15, by + 47 * fs);
    ctx.font = enFont; ctx.fillStyle = 'rgba(255,204,146,.84)';
    ctx.fillText(enTxt, bx + 15, by + 64 * fs);
    ctx.font = coordFont; ctx.fillStyle = 'rgba(255,220,172,.9)';
    ctx.fillText(`${fmtLat(target.lat)} / ${fmtLon(target.lon)}`, bx + 15, by + 82 * fs);
    ctx.textAlign = 'right'; ctx.font = metaFont; ctx.fillStyle = 'rgba(255,192,124,.68)';
    ctx.fillText(`LOCK ${target.code || '—'}`, bx + bw - 14, by + 82 * fs);
    ctx.restore();
  }
  _drawLivePlanar(ctx, t, info, dpr) {
    const L = this.live; if (!L) return false;
    const { mobile, cx, cy, halfW, halfH, x0, y0, w, h } = info;
    const TAU = Math.PI * 2;
    const target = this.target;
    const inU = this._inUrumqi();
    const fs = mobile ? 1 : clamp(w / 700, 0.86, 1);
    this._schoolHit = null;
    const world = 256 * Math.pow(2, L.z);
    const cX = liveLonToX(L.lon), cY = liveLatToY(L.lat);
    const sx = (lon) => cx + (liveLonToX(lon) - cX) * world;
    const sy = (lat) => cy + (liveLatToY(lat) - cY) * world;
    const tz = liveLabelTileZoom(L.z, dpr);
    const n = Math.pow(2, tz), tilePx = world / n;
    const tx0 = Math.max(0, Math.floor((cX + (x0 - cx) / world) * n));
    const tx1 = Math.min(n - 1, Math.floor((cX + (x0 + w - cx) / world) * n));
    const ty0 = Math.max(0, Math.floor((cY + (y0 - cy) / world) * n));
    const ty1 = Math.min(n - 1, Math.floor((cY + (y0 + h - cy) / world) * n));
    const tiles = [];
    let ok = 0, loading = 0, err = 0;
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const rec = this._liveTile(tz, tx, ty);
      tiles.push({ tx, ty, rec });
      if (rec.status === 'ok') ok++; else if (rec.status === 'loading') loading++; else err++;
    }
    L.ok = ok; L.loading = loading; L.err = err;
    if (ok === 0 && loading === 0 && err >= 5) { L.failed = true; L.failedAt = performance.now(); return false; }
    if (this.el && this.el.mapCtl) this.el.mapCtl.classList.remove('off');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    this._rr(ctx, x0, y0, w, h, 8);
    ctx.clip();

    // 0) deep amber bed, then live tiles tinted to the same phosphor palette
    const bg = ctx.createRadialGradient(cx, cy, 20, cx, cy, Math.max(w, h) * 0.75);
    bg.addColorStop(0, 'rgba(40,20,8,1)'); bg.addColorStop(0.58, 'rgba(15,8,3,1)'); bg.addColorStop(1, 'rgba(5,3,1,1)');
    ctx.fillStyle = bg; ctx.fillRect(x0, y0, w, h);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    // First-paint stand-in: our bundled z10 OSM mosaic, re-projected to the live
    // view. Sharp live tiles draw over it as they arrive — no blank holes and no
    // oversized low-zoom labels while the deeper tiles are still streaming in.
    if (inU && PLANAR_TILES.ready && PLANAR_TILES.img && PLANAR_TILES.img.naturalWidth) {
      const ti = PLANAR_TILES;
      const bn = Math.pow(2, ti.z);
      const cols = ti.x1 - ti.x0 + 1, rows = ti.y1 - ti.y0 + 1;
      const sw = ti.img.naturalWidth / cols, sh = ti.img.naturalHeight / rows;
      const latOfBakedTile = (yy) => Math.atan(Math.sinh(Math.PI * (1 - 2 * yy / bn))) * 180 / Math.PI;
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.globalAlpha = 0.55;
      for (let ty = ti.y0; ty <= ti.y1; ty++) {
        const latN = latOfBakedTile(ty), latS = latOfBakedTile(ty + 1);
        const top = sy(latN), bot = sy(latS);
        if (bot < y0 - 1 || top > y0 + h + 1) continue;
        for (let tx = ti.x0; tx <= ti.x1; tx++) {
          const lonW = tx / bn * 360 - 180, lonE = (tx + 1) / bn * 360 - 180;
          const left = sx(lonW), right = sx(lonE);
          if (right < x0 - 1 || left > x0 + w + 1) continue;
          try {
            ctx.drawImage(ti.img, (tx - ti.x0) * sw, (ty - ti.y0) * sh, sw, sh,
              left, top, right - left + 0.8, bot - top + 0.8);
          } catch (e) {}
        }
      }
    }
    ctx.globalAlpha = 0.98;
    for (const { tx, ty, rec } of tiles) {
      if (rec.status !== 'ok') continue;
      const X = cx + (tx / n - cX) * world, Y = cy + (ty / n - cY) * world;
      try { ctx.drawImage(rec.tinted || rec.img, X, Y, tilePx + 0.8, tilePx + 0.8); } catch (e) {}
    }
    ctx.globalAlpha = 1;
    const vg = ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.22, cx, cy, Math.max(w, h) * 0.74);
    vg.addColorStop(0, 'rgba(9,5,2,0)'); vg.addColorStop(0.62, 'rgba(9,5,2,.08)'); vg.addColorStop(1, 'rgba(7,4,2,.56)');
    ctx.fillStyle = vg; ctx.fillRect(x0, y0, w, h);
    const ft = ctx.createLinearGradient(0, y0, 0, y0 + 52);
    ft.addColorStop(0, 'rgba(8,4,2,.84)'); ft.addColorStop(1, 'rgba(8,4,2,0)');
    ctx.fillStyle = ft; ctx.fillRect(x0, y0, w, 52);
    const fb = ctx.createLinearGradient(0, y0 + h - 52, 0, y0 + h);
    fb.addColorStop(0, 'rgba(8,4,2,0)'); fb.addColorStop(1, 'rgba(8,4,2,.86)');
    ctx.fillStyle = fb; ctx.fillRect(x0, y0 + h - 52, w, 52);

    // 1) adaptive graticule
    const visLonMin = liveXToLon(cX + (x0 - cx) / world), visLonMax = liveXToLon(cX + (x0 + w - cx) / world);
    const visLatMax = liveYToLat(cY + (y0 - cy) / world), visLatMin = liveYToLat(cY + (y0 + h - cy) / world);
    const lonStep = liveNiceStep((visLonMax - visLonMin) * 82 / w);
    const latStep = liveNiceStep((visLatMax - visLatMin) * 76 / h);
    const dec = (s) => s >= 0.5 ? 1 : s >= 0.08 ? 2 : 3;
    ctx.lineWidth = 1;
    for (let k = Math.ceil(visLonMin / lonStep); k * lonStep <= visLonMax; k++) {
      const lon = k * lonStep, X = sx(lon);
      if (X < x0 + 0.5 || X > x0 + w - 0.5) continue;
      ctx.strokeStyle = 'rgba(255,171,86,.115)';
      ctx.beginPath(); ctx.moveTo(X, y0 + 0.5); ctx.lineTo(X, y0 + h - 0.5); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,196,126,.55)';
      ctx.beginPath(); ctx.moveTo(X, y0); ctx.lineTo(X, y0 + 5); ctx.moveTo(X, y0 + h - 5); ctx.lineTo(X, y0 + h); ctx.stroke();
      if (!mobile && X > x0 + 122 && X < x0 + w - 70) {
        ctx.font = `500 ${(10.2 * fs).toFixed(2)}px ${PLANAR_MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = 'rgba(255,198,132,.6)';
        ctx.fillText(`${Math.abs(lon).toFixed(dec(lonStep))}°${lon >= 0 ? 'E' : 'W'}`, X, y0 + h - 24);
      }
    }
    for (let k = Math.ceil(visLatMin / latStep); k * latStep <= visLatMax; k++) {
      const lat = k * latStep, Y = sy(lat);
      if (Y < y0 + 0.5 || Y > y0 + h - 0.5) continue;
      ctx.strokeStyle = 'rgba(255,171,86,.115)';
      ctx.beginPath(); ctx.moveTo(x0 + 0.5, Y); ctx.lineTo(x0 + w - 0.5, Y); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,196,126,.55)';
      ctx.beginPath(); ctx.moveTo(x0, Y); ctx.lineTo(x0 + 5, Y); ctx.moveTo(x0 + w - 5, Y); ctx.lineTo(x0 + w, Y); ctx.stroke();
      if (!mobile && Y > y0 + 58 && Y < y0 + h - 36) {
        ctx.font = `500 ${(10.2 * fs).toFixed(2)}px ${PLANAR_MONO}`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = 'rgba(255,198,132,.6)';
        ctx.fillText(`${Math.abs(lat).toFixed(dec(latStep))}°${lat >= 0 ? 'N' : 'S'}`, x0 + 8, Y - 7);
      }
    }

    // 2) the eight administrative divisions (projected live)
    if (inU) {
      let targetPath = null;
      for (const f of URUMQI_FEATURES) {
        const name = f && f.properties && f.properties.name;
        const rings = f && f.geometry && f.geometry.coordinates;
        if (!rings) continue;
        const isT = !!target.place && target.place.includes(name);
        const p = new Path2D();
        for (const poly of rings) for (const ring of poly) {
          for (let i = 0; i < ring.length; i++) {
            const X = sx(ring[i][0]), Y = sy(ring[i][1]);
            if (i === 0) p.moveTo(X, Y); else p.lineTo(X, Y);
          }
          p.closePath();
        }
        if (isT) targetPath = p;
        ctx.fillStyle = isT ? 'rgba(255,178,98,.10)' : 'rgba(255,170,90,.035)';
        ctx.fill(p, 'evenodd');
        ctx.save();
        ctx.lineJoin = 'round';
        ctx.lineWidth = isT ? 1.8 : 1.05;
        ctx.strokeStyle = isT ? 'rgba(255,214,156,.94)' : 'rgba(255,190,118,.6)';
        if (isT) { ctx.shadowColor = 'rgba(255,140,48,.9)'; ctx.shadowBlur = 10; }
        ctx.stroke(p);
        ctx.restore();
      }
      if (targetPath) {
        ctx.save();
        ctx.strokeStyle = `rgba(255,226,172,${(0.32 + 0.3 * (0.5 + 0.5 * Math.sin(t * 2.6))).toFixed(3)})`;
        ctx.lineWidth = 1.5;
        ctx.shadowColor = 'rgba(255,140,48,.95)'; ctx.shadowBlur = 12;
        ctx.stroke(targetPath);
        ctx.restore();
      }
    }

    // vertical scan sweep
    const ph = (t * 0.25) % 1;
    const sweepY = y0 + h * ph;
    const sw = ctx.createLinearGradient(0, sweepY - 34, 0, sweepY);
    sw.addColorStop(0, 'rgba(255,170,78,0)'); sw.addColorStop(0.72, 'rgba(255,172,80,.085)'); sw.addColorStop(1, 'rgba(255,208,142,.22)');
    ctx.fillStyle = sw; ctx.fillRect(x0, sweepY - 34, w, 34);
    ctx.fillStyle = 'rgba(255,222,168,.55)'; ctx.fillRect(x0, sweepY, w, 1);

    // 3) target pulse + bracket at the projected geo point
    const tp = { x: sx(target.lon), y: sy(target.lat) };
    const inView = tp.x > x0 + 18 && tp.x < x0 + w - 18 && tp.y > y0 + 58 && tp.y < y0 + h - 40;
    if (inView) {
      const pulse = (t * 0.72) % 1;
      const pr = 34 + pulse * Math.min(halfW, halfH) * 0.3;
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = `rgba(255,206,140,${(0.3 * (1 - pulse)).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(tp.x, tp.y, pr, 0, TAU); ctx.stroke();
      ctx.strokeStyle = `rgba(255,206,140,${(0.18 * (1 - pulse)).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(tp.x, tp.y, pr * 0.68, 0, TAU); ctx.stroke();
      const b = (mobile ? 25 : 33) + 1.5 * Math.sin(t * 2.1);
      const Lb = mobile ? 8 : 11;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,226,170,.97)'; ctx.lineWidth = mobile ? 1.6 : 2;
      ctx.shadowColor = 'rgba(255,158,68,.95)'; ctx.shadowBlur = 8;
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([ux, uy]) => {
        const X = tp.x + ux * b, Y = tp.y + uy * b;
        ctx.beginPath(); ctx.moveTo(X - ux * Lb, Y); ctx.lineTo(X, Y); ctx.lineTo(X, Y - uy * Lb); ctx.stroke();
      });
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,202,142,.7)'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(tp.x - b - 9, tp.y); ctx.lineTo(tp.x - b - 2, tp.y);
      ctx.moveTo(tp.x + b + 2, tp.y); ctx.lineTo(tp.x + b + 9, tp.y);
      ctx.moveTo(tp.x, tp.y - b - 9); ctx.lineTo(tp.x, tp.y - b - 2);
      ctx.moveTo(tp.x, tp.y + b + 2); ctx.lineTo(tp.x, tp.y + b + 9);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,230,184,.92)';
      ctx.beginPath(); ctx.arc(tp.x, tp.y, 1.5, 0, TAU); ctx.fill();
    }

    // 4) district chips (zoom-out) / compact labels (zoomed in or mobile)
    const nearFit = L.z <= L.fit + 0.55;
    if (inU && !mobile && nearFit) {
      const OFF = {
        '天山区': [0, 120], '沙依巴克区': [-192, 84], '新市区': [-166, -150], '水磨沟区': [190, -92],
        '头屯河区': [-272, -30], '达坂城区': [184, 122], '米东区': [172, -178], '乌鲁木齐县': [-156, 146],
      };
      const k = Math.min(halfW / 360, 1);
      const items = URUMQI_DISTRICTS.map((meta) => {
        const off = OFF[meta.name]; if (!off) return null;
        const ax = sx(meta.lon), ay = sy(meta.lat);
        if (ax < x0 + 16 || ax > x0 + w - 16 || ay < y0 + 46 || ay > y0 + h - 34) return null;
        const enX = cx + off[0] * k, enY = cy + off[1] * k;
        ctx.font = `600 ${(14.5 * fs).toFixed(2)}px ${PLANAR_CN}`;
        const cnW = ctx.measureText(meta.name).width;
        ctx.font = `500 ${(8.8 * fs).toFixed(2)}px ${PLANAR_MONO}`;
        const enW = ctx.measureText(meta.en).width;
        const bw = Math.max(cnW, enW) + 24, bh = Math.round(38 * fs);
        return { meta, ax, ay, lx: enX, ly: enY, bx: enX - bw / 2, by: enY - bh / 2, bw, bh, isT: !!target.place && target.place.includes(meta.name) };
      }).filter(Boolean);
      for (const it of items) {
        const tx = clamp(it.ax, it.bx, it.bx + it.bw), ty = clamp(it.ay, it.by, it.by + it.bh);
        ctx.strokeStyle = it.isT ? 'rgba(255,206,146,.74)' : 'rgba(255,174,102,.34)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(it.ax, it.ay); ctx.lineTo(tx, ty); ctx.stroke();
        ctx.fillStyle = 'rgba(9,5,2,.64)';
        ctx.beginPath(); ctx.arc(it.ax, it.ay, 2.6, 0, TAU); ctx.fill();
        ctx.strokeStyle = it.isT ? 'rgba(255,206,146,.85)' : 'rgba(255,174,102,.5)';
        ctx.beginPath(); ctx.arc(it.ax, it.ay, 3.4, 0, TAU); ctx.stroke();
      }
      for (const it of items) {
        ctx.fillStyle = it.isT ? 'rgba(48,24,8,.9)' : 'rgba(10,6,3,.82)';
        ctx.fillRect(it.bx, it.by, it.bw, it.bh);
        ctx.strokeStyle = it.isT ? 'rgba(255,193,120,.92)' : 'rgba(255,172,98,.38)';
        ctx.lineWidth = 1; ctx.strokeRect(it.bx + 0.5, it.by + 0.5, it.bw - 1, it.bh - 1);
        ctx.fillStyle = it.isT ? '#ffc788' : 'rgba(255,176,103,.78)';
        ctx.fillRect(it.bx, it.by, 2, it.bh);
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `600 ${(14.5 * fs).toFixed(2)}px ${PLANAR_CN}`; ctx.fillStyle = it.isT ? '#fff2df' : '#ffe1bd';
        ctx.fillText(it.meta.name, it.lx, it.by + bh * 0.40);
        ctx.font = `500 ${(8.8 * fs).toFixed(2)}px ${PLANAR_MONO}`; ctx.fillStyle = it.isT ? 'rgba(255,208,154,.9)' : 'rgba(255,180,116,.62)';
        ctx.fillText(it.meta.en, it.lx, it.by + bh * 0.76);
      }
    } else if (inU && mobile && nearFit) {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `600 8.6px ${PLANAR_CN}`;
      for (const name of ['达坂城区', '乌鲁木齐县', '米东区']) {
        const meta = URUMQI_DISTRICTS.find((d) => d.name === name); if (!meta) continue;
        const X = sx(meta.lon), Y = sy(meta.lat);
        if (X < x0 + 22 || X > x0 + w - 22 || Y < y0 + 44 || Y > y0 + h - 34) continue;
        ctx.lineWidth = 2.6; ctx.strokeStyle = 'rgba(10,5,2,.86)';
        ctx.strokeText(meta.name, X, Y);
        ctx.fillStyle = 'rgba(255,222,182,.92)';
        ctx.fillText(meta.name, X, Y);
      }
    } else if (inU && !mobile) {
      // zoomed into the city: small haloed names at the centroids for orientation
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `600 ${(12.5 * fs).toFixed(2)}px ${PLANAR_CN}`;
      for (const meta of URUMQI_DISTRICTS) {
        const X = sx(meta.lon), Y = sy(meta.lat);
        if (X < x0 + 30 || X > x0 + w - 30 || Y < y0 + 54 || Y > y0 + h - 40) continue;
        const isT = !!target.place && target.place.includes(meta.name);
        ctx.lineWidth = 2.8; ctx.strokeStyle = 'rgba(8,4,2,.86)';
        ctx.strokeText(meta.name, X, Y);
        ctx.fillStyle = isT ? 'rgba(255,236,204,.96)' : 'rgba(255,210,160,.78)';
        ctx.fillText(meta.name, X, Y);
      }
    }
    if (this._schoolOverlay && this._school) this._drawSchoolFocus(ctx, t, { x0, y0, w, h, cx, cy, mobile, sx, sy, school: this._school });
    else if (!inU) this._drawTargetPlate(ctx, t, info);
    ctx.restore();

    // 5) plate frame + corner brackets
    ctx.strokeStyle = 'rgba(255,172,92,.46)'; ctx.lineWidth = 1;
    this._rr(ctx, x0 + 0.5, y0 + 0.5, w - 1, h - 1, 8); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,214,158,.94)'; ctx.lineWidth = 1.8;
    const Lq = 18;
    [[x0 + 5, y0 + 5, 1, 1], [x0 + w - 5, y0 + 5, -1, 1], [x0 + 5, y0 + h - 5, 1, -1], [x0 + w - 5, y0 + h - 5, -1, -1]].forEach(([bx, by, ux, uy]) => {
      ctx.beginPath(); ctx.moveTo(bx + ux * Lq, by); ctx.lineTo(bx, by); ctx.lineTo(bx, by + uy * Lq); ctx.stroke();
    });

    // 6) headers
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.font = `600 ${mobile ? 7.4 : (11.2 * fs).toFixed(2)}px ${PLANAR_MONO}`;
    ctx.fillStyle = 'rgba(255,198,132,.94)';
    ctx.fillText(inU ? 'URUMQI · LIVE TILE MAP' : 'LIVE TILE MAP · WGS 84', x0 + 14, y0 + 16);
    if (!mobile && w >= 430) {
      ctx.font = `500 ${(12.8 * fs).toFixed(2)}px ${PLANAR_CN}`;
      ctx.fillStyle = 'rgba(255,222,182,.8)';
      const schoolTitle = this._schoolOverlay && this._school ? `重点校区 · ${this._school.name} · 实时缩放` : '';
      ctx.fillText(schoolTitle || (!inU ? '实时地图 · 正解墨卡托投影' : '乌鲁木齐实景地图 · 实时瓦片 · 可缩放'), x0 + 14, y0 + 36);
    }
    ctx.textAlign = 'right';
    ctx.font = `500 ${mobile ? 6.8 : (9.8 * fs).toFixed(2)}px ${PLANAR_MONO}`;
    ctx.fillStyle = loading ? 'rgba(255,214,166,.94)' : 'rgba(255,190,124,.8)';
    const rightTag = mobile ? `LIVE // Z${L.z.toFixed(1)}` : `LIVE TILES // Z${L.z.toFixed(2)} · ${loading ? 'LOADING ' + loading : err ? 'RETRY ' + err : 'WGS 84'}`;
    ctx.fillText(rightTag, x0 + w - 14, y0 + 16);

    // 7) dynamic scale bar
    const kmPerDegLat = 111.32;
    const pxPerKm = world * Math.cos(L.lat * Math.PI / 180) / (360 * kmPerDegLat);
    const maxBar = Math.min(mobile ? 84 : 96, w * 0.17);
    let km = 0.2;
    for (const cand of [0.2, 0.5, 1, 2, 5, 10, 20, 30, 50, 100]) if (cand * pxPerKm <= maxBar) km = cand;
    const barLen = Math.max(12, km * pxPerKm), bx = x0 + 14, by = y0 + h - 27;
    ctx.strokeStyle = 'rgba(255,198,132,.82)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(bx, by - 4); ctx.lineTo(bx, by); ctx.lineTo(bx + barLen, by); ctx.lineTo(bx + barLen, by - 4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(bx + barLen * 0.5, by - 2.6); ctx.lineTo(bx + barLen * 0.5, by); ctx.stroke();
    ctx.font = `500 ${mobile ? 7 : (9.6 * fs).toFixed(2)}px ${PLANAR_MONO}`;
    ctx.fillStyle = 'rgba(255,206,148,.86)';
    ctx.textAlign = 'left'; ctx.fillText('0', bx, by - 6);
    ctx.textAlign = 'right'; ctx.fillText(`${km} km`, bx + barLen, by - 6);

    // 8) footer hints + attribution
    ctx.textBaseline = 'alphabetic';
    ctx.font = `500 ${mobile ? 6.8 : (9.8 * fs).toFixed(2)}px ${PLANAR_MONO}`;
    ctx.fillStyle = 'rgba(255,184,112,.7)';
    ctx.textAlign = 'left';
    if (mobile) ctx.fillText(`GRID ${lonStep}°`, x0 + 14, y0 + h - 10);
    else if (w >= 430) ctx.fillText('DRAG PAN · WHEEL / PINCH ZOOM', x0 + 14, y0 + h - 10);
    if (mobile) {
      // OSM attribution stays visible on phones too — tucked between the grid label and the TGT tag.
      ctx.textAlign = 'center';
      ctx.font = `500 5.8px ${PLANAR_MONO}`;
      ctx.fillStyle = 'rgba(255,184,112,.6)';
      ctx.fillText('© OSM', cx + 6, y0 + h - 10);
    } else if (w >= 430) {
      ctx.textAlign = 'center';
      ctx.font = `500 ${(8.3 * fs).toFixed(2)}px ${PLANAR_MONO}`;
      ctx.fillStyle = 'rgba(255,184,112,.58)';
      ctx.fillText(w >= 520 ? 'LIVE MAP © OPENSTREETMAP CONTRIBUTORS' : '© OSM', cx, y0 + h - 10);
    }
    if (!mobile) {
      ctx.textAlign = 'right'; ctx.font = `500 ${(9.8 * fs).toFixed(2)}px ${PLANAR_MONO}`; ctx.fillStyle = 'rgba(255,190,120,.72)';
      ctx.fillText(`TGT // ${target.place || ''}`, x0 + w - 14, y0 + h - 10);
    }

    // 9) first-load veil while the initial 64-ish tiles are still streaming
    if (ok === 0 && loading > 0) {
      const veilW = mobile ? 188 : 238, veilH = mobile ? 30 : 36;
      ctx.fillStyle = 'rgba(8,4,2,.82)';
      ctx.fillRect(cx - veilW / 2, cy - veilH / 2, veilW, veilH);
      ctx.strokeStyle = 'rgba(255,186,112,.42)'; ctx.lineWidth = 1;
      ctx.strokeRect(cx - veilW / 2 + 0.5, cy - veilH / 2 + 0.5, veilW - 1, veilH - 1);
      ctx.font = `500 ${mobile ? 8 : (10.6 * fs).toFixed(2)}px ${PLANAR_MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255,214,166,.9)';
      ctx.fillText('FETCHING LIVE TILES · 接入实时地图…', cx, cy + 1);
    }

    const ctl = this.el && this.el.mapCtl;
    if (ctl) {
      const cw = ctl.offsetWidth || (mobile ? 116 : 138);
      ctl.style.left = `${Math.round(x0 + w - 14 - cw)}px`;
      ctl.style.top = `${Math.round(y0 + 28)}px`;
    }
    return true;
  }
  _buildPlanarBase(vw, vh, target, dpr) {
    const TAU = Math.PI * 2;
    const mobile = vw <= 760;
    const cx = this.v.gx;
    const cy = this.v.gy;
    const sideLimit = mobile ? 10 : Math.min(360, clamp(vw * 0.247, 270, 360));
    const halfW = Math.max(120, Math.min(cx - sideLimit, vw - cx - sideLimit, 360));
    const topLim = mobile ? 62 : 78;
    const botLim = mobile ? 136 : 78;
    const halfH = Math.max(140, Math.min(cy - topLim, vh - botLim - cy));
    const x0 = cx - halfW, y0 = cy - halfH, w = halfW * 2, h = halfH * 2;
    const lat0 = target.lat, lon0 = target.lon;
    const cosLat = Math.max(0.2, Math.cos(lat0 * Math.PI / 180));
    const inU = !!URUMQI_FEATURES.length && lat0 > 42.6 && lat0 < 45.2 && lon0 > 86.6 && lon0 < 89.2;
    let scale;
    if (inU) {
      let dx = 0, dy = 0;
      for (const f of URUMQI_FEATURES) {
        const rings = f && f.geometry && f.geometry.coordinates;
        if (!rings) continue;
        for (const poly of rings) for (const ring of poly) for (const pt of ring) {
          dx = Math.max(dx, Math.abs(pt[0] - lon0));
          dy = Math.max(dy, Math.abs(pt[1] - lat0));
        }
      }
      scale = Math.min((halfW - 22) / Math.max(0.001, dx * cosLat), (halfH - 42) / Math.max(0.001, dy));
    } else {
      const kind = (target && target.kind) || 'coord';
      const byKind = { country: 26, sea: 34, city: 2.6, district: 1.6, landmark: 0.8, school: 0.02, coord: 1.2 };
      const spanDeg = Object.prototype.hasOwnProperty.call(byKind, kind) ? byKind[kind] : 1.2;
      scale = Math.min((halfW - 22) / Math.max(0.0001, spanDeg * cosLat), (halfH - 30) / Math.max(0.0001, spanDeg));
    }
    scale = Math.max(24, scale);
    const px = (lon) => cx + (lon - lon0) * cosLat * scale;
    const py = (lat) => cy - (lat - lat0) * scale;
    const canvasW = Math.round(vw * dpr);
    const canvasH = Math.round(vh * dpr);
    const base = document.createElement('canvas');
    base.width = canvasW;
    base.height = canvasH;
    const g = base.getContext('2d');
    if (!g) return null;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    g.save();
    this._rr(g, x0, y0, w, h, 8);
    g.clip();
    const bg = g.createRadialGradient(cx, cy, 20, cx, cy, Math.max(w, h) * 0.72);
    bg.addColorStop(0, 'rgba(64,31,10,0.95)');
    bg.addColorStop(0.55, 'rgba(24,13,5,0.975)');
    bg.addColorStop(1, 'rgba(7,4,2,0.985)');
    g.fillStyle = bg;
    g.fillRect(x0, y0, w, h);

    // dot-matrix substrate
    for (let yy = y0 + 12; yy < y0 + h; yy += 26) {
      for (let xx = x0 + 12; xx < x0 + w; xx += 26) {
        const major = (Math.round(xx / 26) + Math.round(yy / 26)) % 3 === 0;
        g.fillStyle = major ? 'rgba(255,186,110,.22)' : 'rgba(255,166,88,.08)';
        g.fillRect(xx, yy, major ? 1.5 : 1.1, major ? 1.5 : 1.1);
      }
    }

    // Real street / water / settlement fabric: OSM z10 tiles, recoloured amber,
    // re-projected per tile from Web Mercator into this local equirectangular plate.
    if (inU && PLANAR_TILES.ready && PLANAR_TILES.img && PLANAR_TILES.img.naturalWidth) {
      const ti = PLANAR_TILES;
      const n = Math.pow(2, ti.z);
      const cols = ti.x1 - ti.x0 + 1, rows = ti.y1 - ti.y0 + 1;
      const sw = ti.img.naturalWidth / cols, sh = ti.img.naturalHeight / rows;
      const latOfTile = (yy) => Math.atan(Math.sinh(Math.PI * (1 - 2 * yy / n))) * 180 / Math.PI;
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      for (let ty = ti.y0; ty <= ti.y1; ty++) {
        const latN = latOfTile(ty), latS = latOfTile(ty + 1);
        const top = py(latN), bot = py(latS);
        if (bot < y0 || top > y0 + h) continue;
        for (let tx = ti.x0; tx <= ti.x1; tx++) {
          const lonW = tx / n * 360 - 180, lonE = (tx + 1) / n * 360 - 180;
          const left = px(lonW), right = px(lonE);
          if (right < x0 || left > x0 + w) continue;
          g.drawImage(ti.img, (tx - ti.x0) * sw, (ty - ti.y0) * sh, sw, sh, left - 0.4, top - 0.4, right - left + 0.8, bot - top + 0.8);
        }
      }
      // edge fall-off so the district vectors and callouts stay dominant
      const vg = g.createRadialGradient(cx, cy, Math.min(w, h) * 0.16, cx, cy, Math.max(w, h) * 0.74);
      vg.addColorStop(0, 'rgba(14,7,2,0)');
      vg.addColorStop(0.62, 'rgba(14,7,2,.12)');
      vg.addColorStop(1, 'rgba(8,4,2,.66)');
      g.fillStyle = vg;
      g.fillRect(x0, y0, w, h);
    }

    // local equirectangular graticule
    const step = scale >= 150 ? 0.25 : scale >= 75 ? 0.5 : 1;
    const lonA = lon0 - (cx - x0) / (cosLat * scale);
    const lonB = lon0 + (cx + halfW - cx) / (cosLat * scale);
    const latA = lat0 + (cy - (cy + halfH)) / scale;
    const latB = lat0 + (cy - (cy - halfH)) / scale;
    g.lineWidth = 1;
    g.font = `500 8px ${PLANAR_MONO}`;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    let lonIdx = 0;
    for (let lon = Math.ceil(lonA / step) * step; lon <= lonB + 1e-9; lon += step) {
      const X = px(lon);
      if (X < x0 + 0.5 || X > x0 + w - 0.5) continue;
      g.strokeStyle = 'rgba(255,171,86,.17)';
      g.beginPath();
      g.moveTo(X, y0 + 0.5);
      g.lineTo(X, y0 + h - 0.5);
      g.stroke();
      g.strokeStyle = 'rgba(255,190,115,.52)';
      g.beginPath();
      g.moveTo(X, y0); g.lineTo(X, y0 + 5);
      g.moveTo(X, y0 + h - 5); g.lineTo(X, y0 + h);
      g.stroke();
      if (!mobile && X > x0 + 92 && X < x0 + w - 92 && (step * cosLat * scale >= 58 || lonIdx % 2 === 0)) {
        g.fillStyle = 'rgba(255,198,132,.55)';
        g.textAlign = 'center';
        g.fillText(`${lon.toFixed(2)}°E`, X, y0 + h - 27);
      }
      lonIdx++;
    }
    let latIdx = 0;
    for (let lat = Math.ceil(latA / step) * step; lat <= latB + 1e-9; lat += step) {
      const Y = py(lat);
      if (Y < y0 + 0.5 || Y > y0 + h - 0.5) continue;
      g.strokeStyle = 'rgba(255,171,86,.17)';
      g.beginPath();
      g.moveTo(x0 + 0.5, Y);
      g.lineTo(x0 + w - 0.5, Y);
      g.stroke();
      g.strokeStyle = 'rgba(255,190,115,.52)';
      g.beginPath();
      g.moveTo(x0, Y); g.lineTo(x0 + 5, Y);
      g.moveTo(x0 + w - 5, Y); g.lineTo(x0 + w, Y);
      g.stroke();
      if (!mobile && Y > y0 + 44 && Y < y0 + h - 30 && (step * scale >= 60 || latIdx % 2 === 0)) {
        g.fillStyle = 'rgba(255,198,132,.55)';
        g.textAlign = 'left';
        g.fillText(`${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}`, x0 + 8, Y - 6);
      }
      latIdx++;
    }

    // Urban-core street-detail inset (z11 basemap, wider than the main plate).
    // Sits in the empty north-west corner of the plate so it never crowds the
    // district callouts; shown on desktop only.
    if (inU && !mobile) {
      const src = PLANAR_CORE.ready ? PLANAR_CORE : (PLANAR_TILES.ready ? PLANAR_TILES : null);
      if (src && src.img && src.img.naturalWidth) {
        const iw = 142, ih = 116, ix = x0 + 16, iy = y0 + 48;
        const kI = 2.0, latC = 43.812, lonC = 87.60;
        const bx = px(lonC), by = py(latC);
        const tn = Math.pow(2, src.z);
        const tcols = src.x1 - src.x0 + 1, trows = src.y1 - src.y0 + 1;
        const tsw = src.img.naturalWidth / tcols, tsh = src.img.naturalHeight / trows;
        const latOfTile = (yy) => Math.atan(Math.sinh(Math.PI * (1 - 2 * yy / tn))) * 180 / Math.PI;
        g.save();
        g.beginPath();
        g.rect(ix, iy, iw, ih);
        g.clip();
        g.fillStyle = 'rgba(9,5,2,.94)';
        g.fillRect(ix, iy, iw, ih);
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'high';
        for (let ty = src.y0; ty <= src.y1; ty++) {
          const latN = latOfTile(ty), latS = latOfTile(ty + 1);
          const top = iy + ih / 2 + (py(latN) - by) * kI;
          const bot = iy + ih / 2 + (py(latS) - by) * kI;
          if (bot < iy || top > iy + ih) continue;
          for (let tx = src.x0; tx <= src.x1; tx++) {
            const lonW = tx / tn * 360 - 180, lonE = (tx + 1) / tn * 360 - 180;
            const left = ix + iw / 2 + (px(lonW) - bx) * kI;
            const right = ix + iw / 2 + (px(lonE) - bx) * kI;
            if (right < ix || left > ix + iw) continue;
            g.drawImage(src.img, (tx - src.x0) * tsw, (ty - src.y0) * tsh, tsw, tsh, left - 0.35, top - 0.35, right - left + 0.7, bot - top + 0.7);
          }
        }
        // inset centre reticle
        const icx = ix + iw / 2, icy = iy + ih / 2 + 6;
        g.strokeStyle = 'rgba(255,222,168,.72)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(icx - 9, icy); g.lineTo(icx - 3, icy);
        g.moveTo(icx + 3, icy); g.lineTo(icx + 9, icy);
        g.moveTo(icx, icy - 9); g.lineTo(icx, icy - 3);
        g.moveTo(icx, icy + 3); g.lineTo(icx, icy + 9);
        g.stroke();
        g.restore();
        // caption strip + frame
        g.fillStyle = 'rgba(10,5,2,.82)';
        g.fillRect(ix, iy, iw, 13);
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        g.font = `600 6.6px ${PLANAR_MONO}`;
        g.fillStyle = 'rgba(255,208,152,.86)';
        g.fillText('URUMQI CORE · STREET DETAIL ×2.0', ix + 6, iy + 7);
        g.strokeStyle = 'rgba(255,188,118,.58)';
        g.lineWidth = 1;
        g.strokeRect(ix + 0.5, iy + 0.5, iw - 1, ih - 1);
        g.fillStyle = 'rgba(255,214,160,.92)';
        [[ix, iy, 1, 1], [ix + iw, iy, -1, 1], [ix, iy + ih, 1, -1], [ix + iw, iy + ih, -1, -1]].forEach(([bx2, by2, sx2, sy2]) => {
          g.beginPath();
          g.moveTo(bx2 + sx2 * 9, by2); g.lineTo(bx2, by2); g.lineTo(bx2, by2 + sy2 * 9);
          g.stroke();
        });
      }
    }

    // Urumqi district geometry — fills first, borders above
    let targetPath = null;
    const paths = [];
    if (inU) {
      g.lineJoin = 'round';
      g.lineCap = 'round';
      for (let fi = 0; fi < URUMQI_FEATURES.length; fi++) {
        const f = URUMQI_FEATURES[fi];
        if (!f || !f.geometry || !f.geometry.coordinates) continue;
        const name = f.properties && f.properties.name || '';
        const meta = URUMQI_DISTRICTS.find((d) => d.name === name);
        const path = new Path2D();
        for (const poly of f.geometry.coordinates) {
          for (const ring of poly) {
            ring.forEach((pt, ri) => {
              const X = px(pt[0]);
              const Y = py(pt[1]);
              if (ri === 0) path.moveTo(X, Y);
              else path.lineTo(X, Y);
            });
            path.closePath();
          }
        }
        const isT = !!target.place && target.place.includes(name);
        g.fillStyle = isT ? 'rgba(255,150,64,.22)' : (fi % 2 ? 'rgba(255,158,74,.075)' : 'rgba(255,146,62,.045)');
        g.fill(path, 'evenodd');
        if (isT) targetPath = path;
        paths.push({ name, meta, path, isT });
      }
      for (const p of paths) {
        if (p.isT) continue;
        g.strokeStyle = 'rgba(255,177,102,.72)';
        g.lineWidth = 1.05;
        g.stroke(p.path);
      }
      if (targetPath) {
        g.save();
        g.shadowColor = 'rgba(255,138,52,.9)';
        g.shadowBlur = 11;
        g.strokeStyle = 'rgba(255,211,150,.95)';
        g.lineWidth = 1.35;
        g.stroke(targetPath);
        g.restore();
      }
    }

    // header & footer tags inside the plate
    const tagTop = y0 + 16;
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.font = `600 ${mobile ? 7.5 : 9}px ${PLANAR_MONO}`;
    g.fillStyle = 'rgba(255,190,120,.88)';
    g.fillText(inU ? 'URUMQI · 8 DISTRICTS' : 'LOCAL GRID · WGS 84', x0 + 14, tagTop);
    if (!mobile) {
      g.font = `500 11px ${PLANAR_CN}`;
      g.fillStyle = 'rgba(255,222,180,.78)';
      g.fillText(inU ? '乌鲁木齐行政区划 · 局部平面投影' : '局部平面投影 · 正解格网', x0 + 14, tagTop + 17);
    }
    g.textAlign = 'right';
    g.font = `500 ${mobile ? 7 : 8.2}px ${PLANAR_MONO}`;
    g.fillStyle = 'rgba(255,190,120,.74)';
    g.fillText(mobile ? 'PLANE // 2D' : 'LOCAL PLANE // 2D · WGS 84', x0 + w - 14, tagTop);

    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.font = `500 ${mobile ? 7 : 8.2}px ${PLANAR_MONO}`;
    g.fillStyle = 'rgba(255,178,106,.6)';
    g.fillText(mobile ? 'GRID 0.25°' : `GRID ${step}° · TRUE NORTH ↑`, x0 + 14, y0 + h - 11);
    if (!mobile) {
      g.textAlign = 'right';
      g.fillStyle = 'rgba(255,198,132,.75)';
      g.fillText(`TGT // ${target.place || '—'}`, x0 + w - 14, y0 + h - 11);
      g.textAlign = 'center';
      g.font = `500 6.4px ${PLANAR_MONO}`;
      g.fillStyle = 'rgba(255,188,128,.48)';
      g.fillText('BASE MAP © OPENSTREETMAP CONTRIBUTORS', cx, y0 + h - 11);
    } else {
      g.textAlign = 'right';
      g.font = `500 6px ${PLANAR_MONO}`;
      g.fillStyle = 'rgba(255,188,128,.5)';
      g.fillText('© OSM', x0 + w - 10, y0 + h - 11);
    }

    // live distance scale (computed from the local projection, desktop only)
    if (!mobile) {
      const pkm = scale / 111.32;
      let km = 5;
      for (const v of [5, 10, 15, 20, 25, 30, 40, 50, 75, 100]) {
        if (v * pkm <= Math.min(66, w * 0.12)) km = v;
      }
      let len = km * pkm, sx = x0 + 14, sy = y0 + h - 27;
      g.strokeStyle = 'rgba(255,201,134,.66)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(sx, sy); g.lineTo(sx + len, sy);
      g.moveTo(sx, sy - 3); g.lineTo(sx, sy + 3);
      g.moveTo(sx + len / 2, sy - 2); g.lineTo(sx + len / 2, sy + 2);
      g.moveTo(sx + len, sy - 3); g.lineTo(sx + len, sy + 3);
      g.stroke();
      g.font = `500 6.8px ${PLANAR_MONO}`;
      g.fillStyle = 'rgba(255,208,152,.74)';
      g.textAlign = 'left';
      g.textBaseline = 'alphabetic';
      g.fillText('0', sx, sy - 6);
      g.textAlign = 'center';
      g.fillText(`${km} km`, sx + len, sy - 6);
    }

    // district name callouts (desktop) — leader lines behind the chips
    if (inU && !mobile) {
      const OFF = {
        '天山区': [0, 120], '沙依巴克区': [-192, 84], '新市区': [-166, -150], '水磨沟区': [190, -92],
        '头屯河区': [-272, -30], '达坂城区': [184, 122], '米东区': [172, -178], '乌鲁木齐县': [-156, 146],
      };
      const k = Math.min(halfW / 360, 1);
      const items = URUMQI_DISTRICTS.map((meta) => {
        const off = OFF[meta.name];
        if (!off) return null;
        const enX = cx + off[0] * k, enY = cy + off[1] * k;
        g.font = `600 12px ${PLANAR_CN}`;
        const cnW = g.measureText(meta.name).width;
        g.font = `500 7.2px ${PLANAR_MONO}`;
        const enW = g.measureText(meta.en).width;
        const bw = Math.max(cnW, enW) + 18, bh = 31;
        const bx = enX - bw / 2, by = enY - bh / 2;
        return { meta, ax: px(meta.lon), ay: py(meta.lat), lx: enX, ly: enY, bx, by, bw, bh, isT: !!target.place && target.place.includes(meta.name) };
      }).filter(Boolean);
      for (const it of items) {
        const tx = clamp(it.ax, it.bx, it.bx + it.bw);
        const ty = clamp(it.ay, it.by, it.by + it.bh);
        g.strokeStyle = it.isT ? 'rgba(255,206,146,.72)' : 'rgba(255,174,102,.32)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(it.ax, it.ay);
        g.lineTo(tx, ty);
        g.stroke();
      }
      for (const it of items) {
        g.fillStyle = it.isT ? 'rgba(48,24,8,.93)' : 'rgba(12,7,3,.84)';
        g.fillRect(it.bx, it.by, it.bw, it.bh);
        g.strokeStyle = it.isT ? 'rgba(255,193,120,.9)' : 'rgba(255,172,98,.36)';
        g.lineWidth = 1;
        g.strokeRect(it.bx + 0.5, it.by + 0.5, it.bw - 1, it.bh - 1);
        g.fillStyle = it.isT ? '#ffc788' : 'rgba(255,176,103,.78)';
        g.fillRect(it.bx, it.by, 2, it.bh);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = `600 12px ${PLANAR_CN}`;
        g.fillStyle = it.isT ? '#fff2df' : '#ffe1bd';
        g.fillText(it.meta.name, it.lx, it.by + 11);
        g.font = `500 7.2px ${PLANAR_MONO}`;
        g.fillStyle = it.isT ? 'rgba(255,208,154,.9)' : 'rgba(255,180,116,.62)';
        g.fillText(it.meta.en, it.lx, it.by + 22.5);
      }
    } else if (inU && mobile) {
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `600 8.6px ${PLANAR_CN}`;
      for (const name of ['达坂城区', '乌鲁木齐县', '米东区']) {
        const meta = URUMQI_DISTRICTS.find((d) => d.name === name);
        if (!meta) continue;
        const X = px(meta.lon), Y = py(meta.lat);
        g.lineWidth = 2.6;
        g.strokeStyle = 'rgba(12,7,3,.82)';
        g.strokeText(meta.name, X, Y);
        g.fillStyle = 'rgba(255,222,182,.9)';
        g.fillText(meta.name, X, Y);
      }
    }
    g.restore();

    // plate frame + corner brackets
    g.strokeStyle = 'rgba(255,172,92,.42)';
    g.lineWidth = 1;
    this._rr(g, x0 + 0.5, y0 + 0.5, w - 1, h - 1, 8);
    g.stroke();
    g.strokeStyle = 'rgba(255,212,154,.92)';
    g.lineWidth = 1.8;
    const L = 18;
    [[x0 + 5, y0 + 5, 1, 1], [x0 + w - 5, y0 + 5, -1, 1], [x0 + 5, y0 + h - 5, 1, -1], [x0 + w - 5, y0 + h - 5, -1, -1]].forEach(([bx, by, sx, sy]) => {
      g.beginPath();
      g.moveTo(bx + sx * L, by);
      g.lineTo(bx, by);
      g.lineTo(bx, by + sy * L);
      g.stroke();
    });
    return {
      base,
      canvasW,
      canvasH,
      info: { vw, vh, dpr, mobile, cx, cy, halfW, halfH, x0, y0, w, h, scale, cosLat, lat0, lon0, inU, targetPath, place: target.place || '' },
    };
  }
  _drawPlanar(t) {
    const canvas = this.el && this.el.planarCanvas;
    if (!canvas || !this.v) return;
    const vw = this.v.vw, vh = this.v.vh;
    const dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth <= 760 ? 1.5 : 2);
    const target = this.target;
    const originKey = `${target.lat.toFixed(4)},${target.lon.toFixed(4)}`;
    if (this.locked && this._canPlanar() && (!this.live || this.live.originKey !== originKey)) this._liveStart();
    const key = `${vw}|${vh}|${dpr}|${target.lat.toFixed(4)}|${target.lon.toFixed(4)}|${target.place || ''}|${URUMQI_FEATURES.length}|${PLANAR_TILES.ver}|${PLANAR_CORE.ver}|${Math.round(this.v.gx)}|${Math.round(this.v.gy)}`;
    if (key !== this._planarKey || !this._planarBase || !this._planarInfo) {
      const built = this._buildPlanarBase(vw, vh, target, dpr);
      if (!built) return;
      this._planarBase = built.base;
      this._planarInfo = built.info;
      this._planarKey = key;
      canvas.width = built.canvasW;
      canvas.height = built.canvasH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const info = this._planarInfo;
    const TAU = Math.PI * 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Tile servers are rate-limited when several zooms fire at once. If the whole
    // frame failed, stay on the offline base for a beat, then transparently retry;
    // the map controls remain on screen and pressing one also wakes the live map.
    if (this.live && this.live.failed && performance.now() - (this.live.failedAt || 0) > 2200) this._liveRetry();
    if (this.live && !this.live.failed) {
      if (this._drawLivePlanar(ctx, t, info, dpr)) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    if (this.el && this.el.mapCtl) this.el.mapCtl.classList.remove('off');
    ctx.drawImage(this._planarBase, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    this._rr(ctx, info.x0, info.y0, info.w, info.h, 8);
    ctx.clip();

    // vertical scan sweep across the flat plate
    const ph = (t * 0.26) % 1;
    const sy = info.y0 + info.h * ph;
    const sweep = ctx.createLinearGradient(0, sy - 34, 0, sy);
    sweep.addColorStop(0, 'rgba(255,170,78,0)');
    sweep.addColorStop(0.72, 'rgba(255,172,80,.085)');
    sweep.addColorStop(1, 'rgba(255,204,136,.25)');
    ctx.fillStyle = sweep;
    ctx.fillRect(info.x0, sy - 34, info.w, 34);
    ctx.fillStyle = 'rgba(255,222,168,.62)';
    ctx.fillRect(info.x0, sy, info.w, 1);

    // target pulse rings
    const pulse = (t * 0.72) % 1;
    const pr = 36 + pulse * Math.min(info.halfW, info.halfH) * 0.55;
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = `rgba(255,198,128,${(0.38 * (1 - pulse)).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(info.cx, info.cy, pr, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255,198,128,${(0.22 * (1 - pulse)).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(info.cx, info.cy, pr * 0.7, 0, TAU);
    ctx.stroke();
    if (info.targetPath) {
      ctx.save();
      ctx.strokeStyle = `rgba(255,216,154,${(0.3 + 0.26 * (0.5 + 0.5 * Math.sin(t * 2.6))).toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.shadowColor = 'rgba(255,140,48,.9)';
      ctx.shadowBlur = 10;
      ctx.stroke(info.targetPath);
      ctx.restore();
    }
    // center reticle bracket
    const b = 35 + 1.6 * Math.sin(t * 2.1);
    const L = 11;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,222,164,.95)';
    ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(255,158,68,.9)';
    ctx.shadowBlur = 8;
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, syy]) => {
      const X = info.cx + sx * b, Y = info.cy + syy * b;
      ctx.beginPath();
      ctx.moveTo(X - sx * L, Y);
      ctx.lineTo(X, Y);
      ctx.lineTo(X, Y - syy * L);
      ctx.stroke();
    });
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,202,142,.64)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(info.cx - b - 9, info.cy); ctx.lineTo(info.cx - b - 2, info.cy);
    ctx.moveTo(info.cx + b + 2, info.cy); ctx.lineTo(info.cx + b + 9, info.cy);
    ctx.moveTo(info.cx, info.cy - b - 9); ctx.lineTo(info.cx, info.cy - b - 2);
    ctx.moveTo(info.cx, info.cy + b + 2); ctx.lineTo(info.cx, info.cy + b + 9);
    ctx.stroke();
    const school = this._schoolOverlay && this._school ? this._school : null;
    if (school) {
      const sx = (lon) => info.cx + (lon - info.lon0) * info.cosLat * info.scale;
      const sy = (lat) => info.cy - (lat - info.lat0) * info.scale;
      this._drawSchoolFocus(ctx, t, { x0: info.x0, y0: info.y0, w: info.w, h: info.h, cx: info.cx, cy: info.cy, mobile: info.mobile, sx, sy, school });
    } else if (!info.inU) this._drawTargetPlate(ctx, t, info);
    ctx.restore();
  }
  _wave(t, amp) {
    const n = 64;
    const mid = 33;
    const h = 66;
    let d = '';
    for (let i = 0; i < n; i++) {
      const x = i / (n - 1) * 300;
      const env = 0.38 + 0.62 * Math.pow(Math.sin(Math.PI * i / (n - 1)), 0.55);
      const y = clamp(mid - amp * env * (Math.sin(i * 0.55 + t * 6.2) * 0.55 + Math.sin(i * 1.27 - t * 9.4) * 0.29 + Math.sin(i * 2.45 + t * 14.7) * 0.16), 2, h - 2);
      d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    return d;
  }
  _tickUI(t) {
    const p = clamp((t - 0.22) / (CAP_HANDOFF_AT - 0.22), 0, 1);
    const pct = Math.round(p * 100);
    const pctText = `${String(pct).padStart(3, '0')}%`;
    this.el.fill.style.width = `${(p * 100).toFixed(1)}%`;
    this.el.mFill.style.width = `${(p * 100).toFixed(1)}%`;
    this.el.pct.textContent = pctText;
    const tText = `T+${t.toFixed(1).padStart(4, '0')}`;
    this.el.elapsed.textContent = tText;
    const sec = Math.floor(t);
    if (sec !== this._lastSec) {
      this._lastSec = sec;
      this.utcText = new Date().toISOString().slice(11, 19);
      this.el.clock.textContent = this.utcText;
    }
    this.el.mMeta.textContent = `UTC ${this.utcText || '--:--:--'} · ${tText}`;
    let val;
    if (this.locked) val = this.target.finalRange;
    else {
      const q = clamp((t - 0.55) / 4.75, 0, 1);
      const e = 1 - Math.pow(1 - q, 3);
      val = this.target.startRange + (this.target.finalRange - this.target.startRange) * e;
    }
    const rText = val.toFixed(1);
    if (rText !== this.rangeText) {
      this.rangeText = rText;
      this.el.range.textContent = rText;
      this.el.mRange.textContent = rText;
    }
    const logAt = [0.22, 0.48, 0.74, 1.0, 1.28, 1.5];
    this.el.logs.forEach((el, i) => el.classList.toggle('on', t >= logAt[i] || i === 5 && t >= 1.5));
    const ampMap = { boot: 1.3, scan: 7.5, detect: 13.5, lock: 6.2, handoff: 4.4 };
    const amp = ampMap[this.phase] || 1.2;
    if (this.lastWave < 0 || t - this.lastWave > 0.075) {
      this.lastWave = t;
      this.el.wave.setAttribute('d', this._wave(t, amp + Math.sin(t * 3.7) * (this.phase === 'detect' ? 1.5 : 0.5)));
      const specBoost = this.phase === 'boot' ? 0.35 : this.phase === 'lock' ? 0.55 : 0.85;
      this.el.bars.forEach((b, i) => {
        const v = Math.abs(Math.sin(i * 0.77 + t * 2.7 + Math.sin(i * 1.31 + t) * 1.7));
        const v2 = Math.abs(Math.sin(i * 0.21 + t * 1.37));
        b.style.transform = `scaleY(${(0.12 + (0.22 * v + 0.66 * v2) * specBoost).toFixed(3)})`;
      });
    }
    if (this.lastBin < 0 || t - this.lastBin > 0.26) {
      this.lastBin = t;
      const step = Math.floor(t * 3.8);
      let hex = '';
      for (let j = 0; j < 4; j++) {
        let x = (Math.sin(step * 1.71 + j * 4.13) * 0.5 + 0.5 + 0.13) * 0x7fffffff;
        x = (Math.floor(x) ^ (Math.floor(t * 10) + j * 7919)) >>> 0;
        hex += x.toString(16).toUpperCase().padStart(8, '0') + ' ';
      }
      this.el.bin.textContent = hex.trim();
    }
    const deg = (t * 32) % 360;
    this.el.sweep.style.transform = `translate(-50%, -50%) rotate(${deg.toFixed(1)}deg)`;
    this.el.wedge.style.transform = `translate(-50%, -50%) rotate(${(52 - deg * 0.64).toFixed(1)}deg)`;
    if (this.el.rotA) this.el.rotA.setAttribute('transform', `rotate(${(t * 5.2) % 360} ${this.v.gx.toFixed(1)} ${this.v.gy.toFixed(1)})`);
    if (this.el.rotB) this.el.rotB.setAttribute('transform', `rotate(${(-t * 8.4) % 360} ${this.v.gx.toFixed(1)} ${this.v.gy.toFixed(1)})`);
    this._placeBracket(t);
    if (this.root.classList.contains('planar')) this._drawPlanar(t);
    if ((this.phase === 'scan' || this.phase === 'detect') && t - this.lastPing > 0.95) {
      this.lastPing = t;
      sfx.captureCue('tick');
    }
  }
  tick() {
    if (!this.active) return;
    const t = Math.max(0, (performance.now() - this.startedAt) / 1000);
    const p = t < 1.15 ? 'boot' : t < 3.05 ? 'scan' : t < CAP_LOCK_AT ? 'detect' : t < CAP_HANDOFF_AT ? 'lock' : 'handoff';
    if (p !== this.phase) this._setPhase(p);
    const wantPlanar = this.locked && this._canPlanar();
    if (wantPlanar !== this.root.classList.contains('planar')) this.root.classList.toggle('planar', wantPlanar);
    this._tickUI(t);
  }
}
const signalCapture = new SignalCapture();
window.__signalCapture = signalCapture;

function bindUI() {
  bindSearch();
  const bindCaptureEntry = (id) => {
    const el = $(id);
    if (el) el.addEventListener('click', (e) => { e.preventDefault(); signalCapture.toggle(); });
  };
  bindCaptureEntry('captureBtn');
  bindCaptureEntry('mCaptureBtn');
  dom.zoomRange.addEventListener('input', () => { briefing.ensureAutoStart(); setZoom(parseFloat(dom.zoomRange.value)); });
  $('zoomIn').addEventListener('click', () => { briefing.ensureAutoStart(); setZoom(state.targetZoom + ZOOM_STEP); });
  $('zoomOut').addEventListener('click', () => { briefing.ensureAutoStart(); setZoom(state.targetZoom - ZOOM_STEP); });
  const bindRotate = (id, dLon, dLat) => {
    const el = $(id);
    if (el) el.addEventListener('click', () => { briefing.ensureAutoStart(); rotateByStep(dLon, dLat); });
  };
  bindRotate('rotLeft', -12, 0);
  bindRotate('rotRight', 12, 0);
  bindRotate('rotUp', 0, 6);
  bindRotate('rotDown', 0, -6);
  $('resetBtn').addEventListener('click', () => resetToHome());
  $('clearBtn').addEventListener('click', () => clearPick());
  dom.voiceBtn.addEventListener('click', () => briefing.toggle());
  const briefSkip = $('briefSkip');
  if (briefSkip) briefSkip.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); briefing.skip(); });
  if (dom.langOpts) dom.langOpts.forEach((btn) => btn.addEventListener('click', () => briefing.setLanguage(btn.dataset.lang)));
  dom.brightRange.addEventListener('input', () => applyBrightness(parseFloat(dom.brightRange.value)));
  dom.brightRange.addEventListener('dblclick', () => applyBrightness(1));
  dom.brightUp.addEventListener('click', () => changeBrightness(BRIGHT_STEP));
  dom.brightDown.addEventListener('click', () => changeBrightness(-BRIGHT_STEP));
  dom.themeOpts.forEach((btn) => btn.addEventListener('click', () => applyTheme(btn.dataset.theme)));
  window.addEventListener('keydown', (e) => {
    if (signalCapture.active) {
      if (e.key === 'Escape') { e.preventDefault(); signalCapture.exit(); }
      else if (e.key === 'l' || e.key === 'L' || e.key === 'r' || e.key === 'R') { e.preventDefault(); signalCapture.replay(); }
      else if (signalCapture.liveKey(e.key)) { e.preventDefault(); }
      return;
    }
    if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey) && !e.altKey) {
      e.preventDefault();
      focusSearch();
      return;
    }
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const focusTag = (e.target && e.target.tagName || '').toLowerCase();
      if (focusTag !== 'input' && focusTag !== 'textarea' && focusTag !== 'select') {
        e.preventDefault();
        focusSearch();
        return;
      }
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    const k = e.key;
    if (k === 'ArrowLeft') { e.preventDefault(); briefing.ensureAutoStart(); rotateByStep(-4, 0); }
    else if (k === 'ArrowRight') { e.preventDefault(); briefing.ensureAutoStart(); rotateByStep(4, 0); }
    else if (k === 'ArrowUp') { e.preventDefault(); briefing.ensureAutoStart(); rotateByStep(0, 2); }
    else if (k === 'ArrowDown') { e.preventDefault(); briefing.ensureAutoStart(); rotateByStep(0, -2); }
    else if (k === 'l' || k === 'L') { e.preventDefault(); signalCapture.start(); }
    else if (k === 't' || k === 'T') { applyTheme(state.theme === 'military' ? 'tech' : 'military'); }
    else if (k === '[') { changeBrightness(-BRIGHT_STEP); }
    else if (k === ']') { changeBrightness(BRIGHT_STEP); }
  });
  let audioToastTimer = null;
  const showAudioToast = (text) => {
    const el = $('audioToast');
    if (!el) return;
    el.textContent = text;
    el.classList.add('show');
    el.setAttribute('aria-hidden', 'false');
    clearTimeout(audioToastTimer);
    audioToastTimer = setTimeout(() => {
      el.classList.remove('show');
      el.setAttribute('aria-hidden', 'true');
    }, 2600);
  };
  dom.soundBtn.addEventListener('click', async () => {
    if (dom.soundBtn.disabled) return;
    dom.soundBtn.disabled = true;
    try {
      const on = await ambience.toggle();
      dom.soundBtn.classList.toggle('on', on);
      dom.soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      dom.soundLabel.textContent = on ? '背景音 开' : '背景音 关';
      showAudioToast(on ? '背景音已开启 · BGM ON' : '背景音已关闭 · BGM OFF');
    } catch (err) {
      console.warn('background music unavailable', err);
      dom.soundBtn.classList.remove('on');
      dom.soundBtn.setAttribute('aria-pressed', 'false');
      dom.soundLabel.textContent = '背景音 关';
      showAudioToast('背景音启动失败 · 请检查音乐文件');
    } finally {
      dom.soundBtn.disabled = false;
    }
  });
  const syncBgmNow = () => {
    const el = $('bgmNow');
    if (!el) return;
    const track = ambience.currentTrack();
    el.textContent = `${ambience.index + 1}/${ambience.tracks.length} · ${track.short || track.title}`;
  };
  syncBgmNow();
  window.addEventListener('bgm-track', (e) => {
    const d = e.detail || {};
    const title = d.title || '下一首';
    syncBgmNow();
    showAudioToast(d.playing === false ? `已选 · ${title} · 点击背景音播放` : `背景音 · ${title}`);
  });
  const hookBgmStep = (id, dir) => {
    const btn = $(id);
    if (!btn) return;
    btn.addEventListener('click', async () => {
      if (btn.dataset.busy === '1') return;
      btn.dataset.busy = '1';
      try {
        await ambience.step(dir);
        syncBgmNow();
      } catch (err) {
        console.warn('background music switch unavailable', err);
        dom.soundBtn.classList.remove('on');
        dom.soundBtn.setAttribute('aria-pressed', 'false');
        dom.soundLabel.textContent = '背景音 关';
        showAudioToast('背景音切换失败 · 请检查音乐文件');
      } finally {
        btn.dataset.busy = '';
      }
    });
  };
  hookBgmStep('bgmPrev', -1);
  hookBgmStep('bgmNext', 1);
  $('fullBtn').addEventListener('click', async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch (err) { /* ignore */ }
  });
  $('retryBtn').addEventListener('click', () => window.location.reload());
  document.addEventListener('fullscreenchange', () => fitStage());
}
function resetToHome() {
  if (!earthGroup) return;
  state.viewTween = null;
  startViewTween(INIT_LAT, INIT_LON, 0.6);
  setZoom(1);
  clearPick(true);
}
function applyStageResolution(scale) {
  if (!renderer || !composer) return;
  // The stage is laid out at 1280×720 and then CSS-scaled to the window. Match the
  // drawing buffer to that enlarged size so point-sprite glows keep their round shape
  // instead of being stretched/blurred by an upscaled 1280×720 canvas.
  // Phones are GPU-constrained: 1.3x gives crisp particles at ~1600×900 without
  // forcing 3-4K canvases through the bloom composer on mobile GPUs.
  const mobile = window.innerWidth <= 760;
  const close = clamp((state.targetZoom - 1) / 1.5, 0, 1);
  // Mobile thermal budget: keep the bloom canvas close to 1.15–1.30× the
  // 1280×720 stage even at 4× zoom, and do not stack the desktop zoom boost on top.
  const maxRatio = mobile ? 1.15 + 0.15 * close : 2 + 0.6 * close;
  const zoomBoost = mobile ? 1 : 1 + Math.max(0, state.targetZoom - 1) * 0.55;
  const ratio = clamp(scale * (window.devicePixelRatio || 1) * zoomBoost, 1, maxRatio);
  const current = composer.getPixelRatio ? composer.getPixelRatio() : renderer.getPixelRatio();
  if (Math.abs(current - ratio) < 0.025) return;
  renderer.setPixelRatio(ratio);
  renderer.setSize(W, H, false);
  composer.setPixelRatio(ratio);
  composer.setSize(W, H);
}
function fitStage() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (vw <= 760) {
    // Portrait / phone layout: hide the desktop HUD and frame the globe itself
    // between the mobile header (top) and the readout sheet (bottom).
    const header = document.getElementById('mHeader');
    const headerH = header ? header.getBoundingClientRect().height : 112;
    const bottomReserve = Math.max(176, Math.min(232, vw * 0.5));
    const sW = vw / 480;
    const sH = Math.max(0.42, (vh - headerH - bottomReserve) / 607);
    const stageScale = Math.max(0.42, Math.min(sW, sH, 1.25));
    const centerY = headerH + Math.max(190 * stageScale, (vh - headerH - bottomReserve) * 0.46);
    dom.stage.style.left = '50%';
    dom.stage.style.top = `${Math.round(centerY)}px`;
    dom.stage.style.transform = `translate(-50%, -50%) scale(${stageScale})`;
    state.stageScale = stageScale;
    if (signalCapture.active) signalCapture.layout();
    if (renderer && composer) {
      clearTimeout(renderResizeTimer);
      renderResizeTimer = setTimeout(() => applyStageResolution(stageScale), 120);
    }
    return;
  }
  dom.stage.style.left = '50%';
  dom.stage.style.top = '50%';
  const margin = document.fullscreenElement ? 0 : 18;
  const scale = Math.min((vw - margin * 2) / W, (vh - margin * 2) / H);
  const stageScale = Math.max(0.1, scale);
  dom.stage.style.transform = `translate(-50%, -50%) scale(${stageScale})`;
  state.stageScale = stageScale;
  if (signalCapture.active) signalCapture.layout();
  if (renderer && composer) {
    clearTimeout(renderResizeTimer);
    renderResizeTimer = setTimeout(() => applyStageResolution(stageScale), 120);
  }
}

/* ------------------------------------------------------------------ dense holographic surface
   The GLB ships a sparse land-dot layer (~11k). For the science/tech lens we
   rasterise the curated relief textures into a much denser particle surface:
   ~278k land grains (0.28° equal-angle grid) + sampled warm city-light points. */
function makeHoloDotTexture(size = 32) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.34, 'rgba(255,255,255,0.98)');
  grd.addColorStop(0.68, 'rgba(255,255,255,0.34)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  return t;
}
function holoReadPixels(image, w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  c.width = 0; c.height = 0;
  return data;
}
function buildHoloDetail(parent) {
  const dotMap = makeHoloDotTexture(32);
  let seed = 0x1a2b3c4d;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  // --- 1) land particles from water mask + topography ------------------------
  const HW = 1280, HH = 640;
  const water = holoReadPixels(texRefs.water.image, HW, HH);
  const topo = texRefs.topo ? holoReadPixels(texRefs.topo.image, HW, HH) : null;
  const positions = [], colors = [];
  const tc = new THREE.Color();
  for (let gy = 0; gy < HH; gy++) {
    const lat = 90 - (gy + 0.5) * 180 / HH;
    for (let gx = 0; gx < HW; gx++) {
      const i = (gy * HW + gx) * 4;
      // earth-water.png: white = water, black/dark = land
      if ((water[i] + water[i + 1] + water[i + 2]) / 3 >= 128) continue;
      const lon = -180 + (gx + 0.5) * 360 / HW;
      const t = topo ? topo[i] / 255 : 0.08;
      const h = Math.max(0, Math.min(1, (t - 0.03) / 0.52));
      let dx = 0, dy = 0;
      if (topo) {
        const xl = gx > 0 ? gx - 1 : gx, xr = gx < HW - 1 ? gx + 1 : gx;
        const yu = gy > 0 ? gy - 1 : gy, yd = gy < HH - 1 ? gy + 1 : gy;
        dx = (topo[(gy * HW + xr) * 4] - topo[(gy * HW + xl) * 4]) / 255;
        dy = (topo[(yd * HW + gx) * 4] - topo[(yu * HW + gx) * 4]) / 255;
      }
      // light from the north-west: east-rising / south-rising slopes catch it
      const hill = Math.max(0, Math.min(1, 0.5 + (dx + dy) * 2.9));
      const shade = 0.74 + 0.48 * hill;
      let r, g, b;
      if (h < 0.28) { const k = h / 0.28; r = 0.12 + 0.20 * k; g = 0.46 + 0.27 * k; b = 0.64 + 0.21 * k; }
      else if (h < 0.62) { const k = (h - 0.28) / 0.34; r = 0.32 + 0.24 * k; g = 0.73 + 0.17 * k; b = 0.85 + 0.11 * k; }
      else { const k = (h - 0.62) / 0.38; r = 0.56 + 0.32 * k; g = 0.90 + 0.08 * k; b = 0.96 + 0.04 * k; }
      // faint elevation isolines give the Tibetan plateau / Andes extra relief
      const band = (h / 0.11) % 1;
      const contour = h > 0.10 && (band < 0.09 || band > 0.91);
      const gain = (0.69 + 0.47 * h) * shade * (0.92 + 0.16 * rnd()) + (contour ? 0.16 : 0);
      tc.setRGB(Math.min(1, r * gain + (contour ? 0.03 : 0)), Math.min(1, g * gain + (contour ? 0.03 : 0)), Math.min(1, b * gain + (contour ? 0.04 : 0)), THREE.SRGBColorSpace);
      colors.push(tc.r, tc.g, tc.b);
      const dir = latLonToLocalDir(lat, lon);
      const rad = 1.003 + 0.014 * Math.pow(h, 1.35) + (rnd() - 0.5) * 0.0008;
      positions.push(dir.x * rad, dir.y * rad, dir.z * rad);
    }
  }
  const landGeo = new THREE.BufferGeometry();
  landGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  landGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const landSize = 1.18;
  const landMat = new THREE.PointsMaterial({
    size: landSize, sizeAttenuation: false, map: dotMap, vertexColors: true,
    transparent: true, opacity: 0.95, alphaTest: 0.02, depthWrite: false, depthTest: true,
    blending: THREE.NormalBlending, toneMapped: false,
  });
  const land = new THREE.Points(landGeo, landMat);
  land.name = 'HoloLandGrains';
  land.frustumCulled = false;
  land.renderOrder = 1;
  parent.add(land);

  // --- 2) warm city lights sampled from the Black Marble night texture -------
  const lpos = [], lcol = [];
  let lightCount = 0;
  const nightImage = texRefs.night && texRefs.night.image;
  if (nightImage && nightImage.naturalWidth) {
    const nw = nightImage.naturalWidth, nh = nightImage.naturalHeight;
    const nc = document.createElement('canvas'); nc.width = nw; nc.height = nh;
    const nctx = nc.getContext('2d', { willReadFrequently: true });
    nctx.drawImage(nightImage, 0, 0);
    const nd = nctx.getImageData(0, 0, nw, nh).data;
    const LW = 1600, LH = 800;
    for (let ly = 0; ly < LH; ly++) {
      const sy = Math.min(nh - 1, Math.floor((ly + 0.5) * nh / LH));
      const lat = 90 - (ly + 0.5) * 180 / LH;
      for (let lx = 0; lx < LW; lx++) {
        const sx = Math.min(nw - 1, Math.floor((lx + 0.5) * nw / LW));
        const i = (sy * nw + sx) * 4;
        const r = nd[i], g = nd[i + 1], b = nd[i + 2];
        if (r <= 12 || r <= g * 0.55 || r <= b * 0.5) continue;
        const k = Math.min(1, (r - 12) / 50);
        tc.setRGB(0.80 + 0.20 * k, 0.44 + 0.42 * k, 0.16 + 0.54 * k, THREE.SRGBColorSpace);
        lcol.push(tc.r, tc.g, tc.b);
        const lon = -180 + (lx + 0.5) * 360 / LW;
        const dir = latLonToLocalDir(lat, lon);
        const rad = 1.016 + 0.003 * k + (rnd() - 0.5) * 0.0008;
        lpos.push(dir.x * rad, dir.y * rad, dir.z * rad);
        lightCount++;
      }
    }
    nc.width = 0; nc.height = 0;
  }
  let lights = null, lightMat = null;
  const lightSize = 1.25;
  if (lightCount) {
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lpos, 3));
    lg.setAttribute('color', new THREE.Float32BufferAttribute(lcol, 3));
    lightMat = new THREE.PointsMaterial({
      size: lightSize, sizeAttenuation: false, map: dotMap, vertexColors: true,
      transparent: true, opacity: 0.9, alphaTest: 0.01, depthWrite: false, depthTest: true,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    lights = new THREE.Points(lg, lightMat);
    lights.name = 'HoloCityLights';
    lights.frustumCulled = false;
    lights.renderOrder = 2;
    parent.add(lights);
  }
  const group = new THREE.Group();
  group.name = 'HoloDetailLayer';
  // A second, wider halo layer gives the city lights an amber bloom that stays
  // readable over the bright day-side surface after the baked GLB dots fade.
  // It shares the light geometry, so the extra cost is only one more 20k-point draw.
  let lightGlow = null, lightGlowMat = null;
  if (lights) {
    lightGlowMat = new THREE.PointsMaterial({
      size: lightSize * 2, sizeAttenuation: false, map: dotMap, vertexColors: true,
      transparent: true, opacity: 0.18, alphaTest: 0.001, depthWrite: false, depthTest: true,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    lightGlow = new THREE.Points(lights.geometry, lightGlowMat);
    lightGlow.name = 'HoloCityGlow';
    lightGlow.frustumCulled = false;
    lightGlow.renderOrder = 3;
    parent.add(lightGlow);
  }
  // keep a handle for theme toggles; objects stay direct children of earthGroup
  holoDetail = {
    group, land, lights, lightGlow, landMat, lightMat, lightGlowMat, landSize, lightSize,
    landCount: positions.length / 3, lightCount,
  };
  earthDetailObjs.holo = [land].concat(lights ? [lights, lightGlow] : []);
  return holoDetail;
}

/* ------------------------------------------------------------------ scene */
function buildScene(gltf) {
  scene = new THREE.Scene();
  scene.background = null;
  camera = new THREE.OrthographicCamera(-W / (2 * BASE_R), W / (2 * BASE_R), H / (2 * BASE_R), -H / (2 * BASE_R), 0.1, 100);
  camera.position.set(0, 0, 30);
  camera.zoom = 1;
  camera.lookAt(0, 0, 0);

  // soft studio-like IBL for the machined metal parts
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.72;
    pmrem.dispose();
  } catch (err) { /* environment is optional */ }

  const hemi = new THREE.HemisphereLight(0x9ee6ff, 0x04121a, 0.28);
  scene.add(hemi);
  const keyLight = new THREE.DirectionalLight(0xd7f3ff, 1.2);
  keyLight.position.set(-4.5, 6.5, 9);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0xffb56e, 0.9);
  rimLight.position.set(6.5, -1.5, 5);
  scene.add(rimLight);
  const topFill = new THREE.DirectionalLight(0x6edfff, 0.6);
  topFill.position.set(1.5, 6, -4);
  scene.add(topFill);
  const baseLight = new THREE.PointLight(0xffa24d, 5.5, 6, 2);
  baseLight.position.set(0, -1.62, 1.15);
  scene.add(baseLight);
  // disabled: its studio glint sat at a fixed screen position while the globe rotated,
  // reading as a light spot that followed the viewing angle
  const keyPoint = new THREE.PointLight(0x65ddff, 0, 7, 2);
  keyPoint.position.set(-1.8, 1.2, 2.3);
  scene.add(keyPoint);
  lightsRef = { hemi, keyLight, rimLight, topFill, baseLight, keyPoint };

  const named = (n) => gltf.scene.getObjectByName(n);
  const firstMesh = (o) => {
    if (!o) return null;
    if (o.isMesh) return o;
    let found = null;
    o.traverse((child) => { if (!found && child.isMesh) found = child; });
    return found;
  };
  // Register every material BEFORE any Earth node is re-parented out of gltf.scene,
  // otherwise the Earth materials would never receive the look-dev values below.
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    o.frustumCulled = false;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((m) => { materialRefs[m.name || '(unnamed)'] = m; });
  });

  // --- Earth assembly (scaled with zoom) ------------------------------------------------
  earthGroup = new THREE.Group();
  earthGroup.name = 'EarthAssembly';
  const earthParts = ['Earth_Core', 'Earth_LandDots', 'Earth_CityDots', 'Earth_Graticule'].map(named).filter(Boolean);
  earthCore = named('Earth_Core');
  const detailDots = ['Earth_LandDots', 'Earth_CityDots'].map((name) => firstMesh(named(name))).filter(Boolean);
  const detailGraticule = firstMesh(named('Earth_Graticule'));
  ['Earth_Core', 'Earth_LandDots', 'Earth_CityDots', 'Earth_Graticule'].forEach((name) => {
    const o = named(name);
    if (!o) return;
    o.position.set(0, 0, 0);
    earthGroup.add(o);
  });
  earthDetailObjs = {
    dots: detailDots,
    graticule: detailGraticule || null,
  };
  earthGroup.quaternion.copy(state.orientation);
  scene.add(earthGroup);

  // Fresnel atmosphere shell
  const atmoMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0x3fd5ff) }, uPower: { value: 3.2 }, uIntensity: { value: 0.42 } },
    vertexShader: [
      'varying vec3 vN;', 'varying vec3 vView;',
      'void main() {',
      '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
      '  vN = normalize(normalMatrix * normal);',
      '  vView = normalize(-mv.xyz);',
      '  gl_Position = projectionMatrix * mv;',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uColor;', 'uniform float uPower;', 'uniform float uIntensity;',
      'varying vec3 vN;', 'varying vec3 vView;',
      'void main() {',
      '  float f = pow(1.0 - clamp(dot(normalize(vN), normalize(vView)), 0.0, 1.0), uPower);',
      '  gl_FragColor = vec4(uColor * f * uIntensity, f);',
      '}',
    ].join('\n'),
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide,
  });
  atmosphere = new THREE.Mesh(new THREE.SphereGeometry(1.012, 96, 64), atmoMat);
  atmosphere.name = 'Atmosphere';
  atmosphere.renderOrder = 2;
  earthGroup.add(atmosphere);
  try { buildHoloDetail(earthGroup); } catch (err) { console.warn('Holo detail layer unavailable', err); }

  // --- materials tuning ---------------------------------------------------------------
  gltf.scene.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    o.material.envMapIntensity = 0.75;
    o.frustumCulled = false;
    const m = o.material;
    materialRefs[m.name] = m;
  });
  const M = materialRefs;
  if (M.M_EarthHolo) {
    M.M_EarthHolo.emissive.set(0x6fdcff);
    M.M_EarthHolo.color.set(0x8ed7e6);
    M.M_EarthHolo.emissiveIntensity = 1.65;
    M.M_EarthHolo.roughness = 1.0;
    M.M_EarthHolo.metalness = 0.0;
    M.M_EarthHolo.specularIntensity = 0.0;
    M.M_EarthHolo.envMapIntensity = 0.0;
    if (M.M_EarthHolo.map) M.M_EarthHolo.map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    if (M.M_EarthHolo.emissiveMap) M.M_EarthHolo.emissiveMap.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  }
  if (M.M_Grid) { M.M_Grid.emissiveIntensity = 0.85; M.M_Grid.envMapIntensity = 0.1; M.M_Grid.transparent = true; M.M_Grid.opacity = 0.8; }
  if (M.M_DotCyan) { M.M_DotCyan.emissiveIntensity = 1.7; M.M_DotCyan.envMapIntensity = 0.25; }
  if (M.M_DotAmber) { M.M_DotAmber.emissiveIntensity = 4.2; M.M_DotAmber.envMapIntensity = 0.25; }
  if (M.M_Lens) M.M_Lens.emissiveIntensity = 3.15;
  if (M.M_AmberGlow) M.M_AmberGlow.emissiveIntensity = 2.15;
  if (M.M_CyanGlow) M.M_CyanGlow.emissiveIntensity = 1.6;
  if (M.M_DarkMetal) { M.M_DarkMetal.envMapIntensity = 0.46; M.M_DarkMetal.roughness = 0.5; M.M_DarkMetal.metalness = 0.82; }
  if (M.M_Steel) { M.M_Steel.envMapIntensity = 0.48; M.M_Steel.roughness = 0.36; M.M_Steel.metalness = 0.92; }
  if (M.M_Brass) { M.M_Brass.envMapIntensity = 0.52; M.M_Brass.roughness = 0.34; M.M_Brass.metalness = 0.96; }
  pulseRefs = {
    dotAmber: M.M_DotAmber ? M.M_DotAmber.emissiveIntensity : 0,
    lens: M.M_Lens ? M.M_Lens.emissiveIntensity : 0,
    amberGlow: M.M_AmberGlow ? M.M_AmberGlow.emissiveIntensity : 0,
    atmo: 0.40,
  };
  realEarthMat = makeRealEarthMaterial();

  // --- fixed hardware frame -----------------------------------------------------------
  hwMain = named('Hardware_Main');
  hwMain.removeFromParent();
  hwMain.rotation.set(Math.PI / 2, 0, 0);
  hwMain.scale.setScalar(HW_SCALE);
  scene.add(hwMain);

  // --- orbiting gyro rings (spin in their own plane, inside zoom-scaled pivots) --------
  function makeGyro(name, tiltX, tiltY, rate, phase) {
    const mesh = named(name);
    mesh.removeFromParent();
    mesh.position.set(0, 0, 0);
    mesh.rotation.set(Math.PI / 2, 0, 0);
    const pivot = new THREE.Group();
    pivot.rotation.set(tiltX, tiltY, phase);
    pivot.add(mesh);
    scene.add(pivot);
    return { pivot, mesh, rate, phase, tiltX, tiltY };
  }
  gyroA = makeGyro('Gyro_A', 0.075, 0.035, 0.075, 0.4);
  gyroB = makeGyro('Gyro_B', 0.055, -0.07, -0.048, 2.0);

  // --- projector pedestal ---------------------------------------------------------------
  const proj = named('Projector');
  if (proj) {
    proj.removeFromParent();
    const wrap = new THREE.Group();
    wrap.scale.setScalar(PROJ_SCALE);
    wrap.add(proj);
    scene.add(wrap);
    projector = wrap;
  }

  // --- distant stars (tech skin only; hidden in the tactical map skin) -------------------
  starfield = makeStarfield();
  scene.add(starfield);

  // --- marker for picked coordinate ------------------------------------------------------
  setupMarker();

  // --- post-processing --------------------------------------------------------------------
  const mobileRender = window.innerWidth <= 760;
  const dpr = Math.min(window.devicePixelRatio || 1, mobileRender ? 1.2 : 1.75);
  renderer.setPixelRatio(dpr);
  renderer.setSize(W, H, false);
  // Phones render the same scene at 30 fps, at a lower internal resolution and
  // without MSAA; the desktop keeps 2× MSAA and the high-resolution bloom pass.
  const rt = new THREE.WebGLRenderTarget(W * dpr, H * dpr, { type: THREE.HalfFloatType, samples: mobileRender ? 0 : 2 });
  composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(dpr);
  composer.setSize(W, H);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = new UnrealBloomPass(new THREE.Vector2(W, H), 0.3, 0.46, 0.82);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  raycaster = new THREE.Raycaster();
  pointerNdc = new THREE.Vector2();
  applyTheme(state.theme, false);
  applyBrightness(state.brightness);
  initialized = true;
  fitStage();
  syncAxisHUD(new Date());
  updateZoomUI();
  updateClock(true);
}

function makeStarfield() {
  const count = 240;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  let seed = 20261219;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (rnd() - 0.5) * 6.2;
    pos[i * 3 + 1] = (rnd() - 0.5) * 3.55;
    pos[i * 3 + 2] = -8 - rnd() * 9;
    const warm = rnd() > 0.86;
    const v = 0.35 + rnd() * 0.55;
    if (warm) { col[i * 3] = v; col[i * 3 + 1] = v * 0.78; col[i * 3 + 2] = v * 0.5; }
    else { col[i * 3] = v * 0.55; col[i * 3 + 1] = v * 0.82; col[i * 3 + 2] = v; }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    size: 1.35, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.55,
    depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const stars = new THREE.Points(geo, mat);
  stars.frustumCulled = false;
  stars.renderOrder = -2;
  return stars;
}

/* ------------------------------------------------------------------ frame loop */
function updateCameraForZoom(dt) {
  // ease the zoom and keep the Earth centre pinned at (CENTER_X, CENTER_Y)
  if (Math.abs(state.targetZoom - state.zoom) > 0.0002) {
    state.zoom += (state.targetZoom - state.zoom) * Math.min(1, dt * 9.5);
  } else {
    state.zoom = state.targetZoom;
  }
  camera.zoom = state.zoom;
  camera.position.y = -Y_SHIFT / (BASE_R * state.zoom);
  camera.lookAt(0, camera.position.y, 0);
  camera.updateProjectionMatrix();
  if (earthGroup) earthGroup.scale.setScalar(state.zoom);
  if (holoDetail) {
    // Keep the grain size close to constant on screen while zooming in, so a
    // close-up reads as a detailed map instead of a field of giant squares.
    const k = state.zoom > 1
      ? (0.86 + 0.16 * Math.min(state.zoom, 1.6)) / (1 + (state.zoom - 1) * 0.55)
      : 0.86 + 0.16 * state.zoom;
    // From 2.4x upward the original GLB dot meshes step aside and these fine
    // round grains take over. Let them grow with the zoom so the hologram stays
    // legible at 3x–4x instead of thinning out into invisible points.
    const grain = 1 + 5.5 * smoothstep((state.zoom - 2.35) / 1.15);
    // City lights also replace their faded GLB counterparts. Give the warm
    // grains an earlier, stronger zoom boost plus a soft amber halo so they do
    // not disappear against the bright terrain at 2.5x–4x.
    const lightFocus = smoothstep((state.zoom - 1.35) / 1.35);
    holoDetail.landMat.size = holoDetail.landSize * k * grain;
    if (holoDetail.lightMat) {
      holoDetail.lightMat.size = Math.min(12.5, holoDetail.lightSize * k * grain * (1 + 2.8 * lightFocus));
      holoDetail.lightMat.color.setRGB(1, 1 - 0.28 * lightFocus, 1 - 0.58 * lightFocus);
    }
    if (holoDetail.lightGlowMat) {
      holoDetail.lightGlowMat.size = (holoDetail.lightMat ? holoDetail.lightMat.size : holoDetail.lightSize * k * grain) * 2;
      holoDetail.lightGlowMat.opacity = 0.16 + 0.20 * lightFocus;
      holoDetail.lightGlowMat.color.setRGB(1, 1 - 0.18 * lightFocus, 1 - 0.40 * lightFocus);
    }
    holoDetail.landMat.opacity = 0.95 + 0.05 * smoothstep((state.zoom - 2.0) / 0.8);
    if (holoDetail.lightMat) holoDetail.lightMat.opacity = 0.9 + 0.1 * smoothstep((state.zoom - 2.0) / 0.8);
  }
  // The original GLB land/city dots are meshes and grow with the globe. Tame
  // their bloom and emission as we pull in, so close-ups stay crisp instead of
  // blowing out into glowing tiles.
  const zt = clamp((state.zoom - 1) / (ZOOM_MAX - 1), 0, 1);
  const dotsFade = 1 - smoothstep((state.zoom - 2.15) / 0.85);
  if (state.theme === 'tech' && materialRefs && materialRefs.M_DotCyan) {
    materialRefs.M_DotCyan.emissiveIntensity = 1.7 * (1 - 0.52 * zt) * dotsFade;
    materialRefs.M_DotCyan.transparent = true;
    materialRefs.M_DotCyan.opacity = dotsFade;
    if (materialRefs.M_DotAmber) {
      materialRefs.M_DotAmber.transparent = true;
      materialRefs.M_DotAmber.opacity = dotsFade;
    }
    if (earthDetailObjs.dots) earthDetailObjs.dots.forEach((o) => { o.visible = dotsFade > 0.012; });
    if (bloomPass) {
      bloomPass.strength = 0.30 - 0.04 * zt;
      bloomPass.radius = 0.46 - 0.08 * zt;
      bloomPass.threshold = 0.82 + 0.04 * zt;
    }
  }
  if (gyroA) gyroA.pivot.scale.setScalar(GYRO_SCALE * state.zoom);
  if (gyroB) gyroB.pivot.scale.setScalar(GYRO_SCALE * state.zoom);
}
function animate(ms) {
  requestAnimationFrame(animate);
  if (!initialized) return;
  // Mobile thermal budget: redraw at ~30 fps. Skipped ticks do not advance
  // lastFrameMs, so the simulation and transitions keep their real-time speed.
  if (window.innerWidth <= 760 && ms - lastFrameMs < 31.5) return;
  const dt = Math.min(0.05, (ms - lastFrameMs) / 1000 || 0.016);
  lastFrameMs = ms;
  paintCount++;
  const t = ms / 1000;

  // zoom / camera
  updateCameraForZoom(dt);
  updateZoomUI();

  // orientation: explicit centre lat/lon (no roll); smooth only button/key steps
  if (state.viewTween) {
    const tw = state.viewTween;
    tw.t += dt / tw.dur;
    const k = easeInOut(Math.min(1, tw.t));
    state.view.lat = tw.fromLat + tw.dLat * k;
    state.view.lon = wrapLon(tw.fromLon + tw.dLon * k);
    applyViewOrientation();
    if (tw.t >= 1) {
      state.view.lat = tw.toLat;
      state.view.lon = tw.toLon;
      applyViewOrientation();
      state.viewTween = null;
      if (typeof tw.onDone === 'function') tw.onDone();
    }
  }
  earthGroup.quaternion.copy(state.orientation);

  // subtle life: orbiting gyros, breathing emitters, twinkling cities
  if (gyroA) gyroA.pivot.rotation.z = gyroA.phase + t * gyroA.rate;
  if (gyroB) gyroB.pivot.rotation.z = gyroB.phase + t * gyroB.rate;
  const zoomLightDim = state.theme === 'tech' ? 1 - 0.25 * clamp((state.zoom - 1) / (ZOOM_MAX - 1), 0, 1) : 1;
  const amberFade = state.theme === 'tech' ? 1 - smoothstep((state.zoom - 2.15) / 0.85) : 1;
  if (materialRefs.M_DotAmber) materialRefs.M_DotAmber.emissiveIntensity = pulseRefs.dotAmber * zoomLightDim * amberFade * (1 + Math.sin(t * 1.45) * 0.1);
  if (materialRefs.M_Lens) materialRefs.M_Lens.emissiveIntensity = pulseRefs.lens * (1 + Math.sin(t * 1.8) * 0.1);
  if (materialRefs.M_AmberGlow) materialRefs.M_AmberGlow.emissiveIntensity = pulseRefs.amberGlow * (1 + Math.sin(t * 1.15 + 1.0) * 0.09);
  if (atmosphere) atmosphere.material.uniforms.uIntensity.value = pulseRefs.atmo + Math.sin(t * 0.6) * 0.035;
  if (marker && marker.visible) {
    const el = (pickFx && pickFx.active) ? Math.max(0, t - pickFx.t0) : 9;
    const pop = Math.min(1, el / 0.5);
    const c1 = 1.70158;
    const easeOutBack = 1 + (c1 + 1) * Math.pow(pop - 1, 3) + c1 * Math.pow(pop - 1, 2);
    const grow = pop < 1 ? 0.28 + 0.72 * easeOutBack : 1;
    marker.material.rotation = t * 0.22;
    const s = 0.155 * grow * (1 + Math.sin(t * 2.6) * 0.03);
    marker.scale.setScalar(Math.max(0.001, s));
  }
  if (pickFx && pickFx.active) {
    const el = Math.max(0, t - pickFx.t0);
    const ringLife = 1.3;
    const ringCycle = 1.55;
    pickFx.rings.forEach((r, i) => {
      const raw = el - i * 0.16;
      if (raw < 0) { r.material.opacity = 0; return; }
      const p = (raw % ringCycle) / ringLife;
      if (p >= 1) { r.material.opacity = 0; return; }
      const e = 1 - Math.pow(1 - p, 3);
      r.scale.setScalar(0.012 + 0.158 * e);
      r.material.opacity = Math.pow(1 - p, 2.1) * 0.95;
      r.rotation.z = (i % 2 ? -1 : 1) * el * 0.42;
    });
    const b = Math.min(1, el / 0.3);
    const be = 1 - Math.pow(1 - b, 3);
    const h = 0.27 * be;
    pickFx.steady.scale.setScalar(0.128 + Math.sin(el * 2.1) * 0.012);
    pickFx.steady.rotation.z = el * 0.22;
    pickFx.steadyMat.opacity = b * (0.42 + Math.sin(el * 3.4) * 0.12);
    // World-space vertical locator pillar: from the picked surface point,
    // straight screen-up, anchored above the rendered Earth shell (1.08 * zoom).
    if (state.picked) {
      const dir = latLonToLocalDir(state.picked.lat, state.picked.lon, pickFx.worldDir).applyQuaternion(earthGroup.quaternion);
      const front = dir.z > 0.02;
      pickFx.beamRoot.visible = front;
      if (front) {
        pickFx.beamRoot.position.copy(dir).multiplyScalar(1.084 * state.zoom);
        pickFx.beam.scale.y = Math.max(0.0001, h);
        pickFx.tip.position.y = h;
      }
    } else {
      pickFx.beamRoot.visible = false;
    }
    pickFx.beamMat.opacity = b < 1 ? be * 0.95 : 0.52;
    pickFx.tipMat.opacity = b * (0.78 + Math.sin(el * 7.2) * 0.15);
    pickFx.tip.scale.setScalar(0.88 + Math.sin(el * 7.2) * 0.12);
  }

  // hover cursor (throttled to one raycast per frame)
  if (hoverDirty && !state.dragging) {
    const ev = hoverDirty; hoverDirty = null;
    hoverAtEvent({ clientX: ev.clientX, clientY: ev.clientY });
  }

  // HUD live values
  syncAxisHUD(new Date());
  updateClock();
  briefing.tick();
  signalCapture.tick();

  composer.render();
}

/* ------------------------------------------------------------------ boot */
// Download the GLB in bounded Range chunks when the server supports them.
// Public tunnels often cap a single request's lifetime, while each chunk stays small.
async function loadOnlineGlb(url, onProgress) {
  const CHUNK = 512 * 1024;
  const first = await fetch(url, { headers: { Range: `bytes=0-${CHUNK - 1}` } });
  if (!first.ok) throw new Error(`GLB request failed: ${first.status}`);
  if (first.status !== 206) {
    // Plain python http.server and similar servers ignore Range: use the normal body.
    const whole = await first.arrayBuffer();
    onProgress(whole.byteLength, whole.byteLength);
    return whole;
  }
  const cr = first.headers.get('Content-Range') || '';
  const m = /^bytes\s+0-(\d+)\/(\d+)$/.exec(cr);
  if (!m) throw new Error(`Unexpected Content-Range: ${cr}`);
  const total = Number(m[2]);
  const parts = [new Uint8Array(await first.arrayBuffer())];
  let received = parts[0].byteLength;
  onProgress(received, total);
  const jobs = [];
  let cursor = received;
  while (cursor < total) {
    const end = Math.min(total - 1, cursor + CHUNK - 1);
    jobs.push([cursor, end]);
    cursor = end + 1;
  }
  const out = new Array(jobs.length);
  let next = 0;
  const controller = new AbortController();
  let wholeBuffer = null;
  const worker = async () => {
    for (;;) {
      if (wholeBuffer !== null) return;
      const k = next++;
      if (k >= jobs.length) return;
      const [a, b] = jobs[k];
      let res;
      try {
        res = await fetch(url, { headers: { Range: `bytes=${a}-${b}` }, signal: controller.signal });
      } catch (err) {
        if (wholeBuffer !== null) return;
        throw err;
      }
      if (res.status === 200) {
        // A CDN may ignore Range for one request (or after a cache miss) and
        // answer with the complete compressed file. Use that full body instead
        // of failing the remaining workers.
        const full = await res.arrayBuffer();
        if (wholeBuffer === null) {
          wholeBuffer = full;
          onProgress(full.byteLength, full.byteLength);
          controller.abort();
        }
        return;
      }
      if (res.status !== 206) throw new Error(`GLB chunk failed: ${res.status}`);
      const buf = new Uint8Array(await res.arrayBuffer());
      if (wholeBuffer !== null) return;
      out[k] = buf;
      received += buf.byteLength;
      onProgress(received, total);
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(3, jobs.length) }, worker));
  } catch (err) {
    if (wholeBuffer === null) throw err;
  }
  if (wholeBuffer !== null) return wholeBuffer;
  if (received !== total) throw new Error('GLB download was incomplete');
  const merged = new Uint8Array(total);
  let off = 0;
  for (const p of parts.concat(out)) { merged.set(p, off); off += p.byteLength; }
  return merged.buffer;
}
async function boot() {
  try {
    setLoader(4, '初始化世界服务器…');
    if (!dom.stage) throw new Error('stage missing');
    fitStage();
    window.addEventListener('resize', fitStage);
    const phoneBoot = window.innerWidth <= 760;
    renderer = new THREE.WebGLRenderer({ canvas: dom.gl, antialias: !phoneBoot, alpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = BASE_EXPOSURE * state.brightness;
    setLoader(10, '载入世界地图与地球纹理…');
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const texLoader = new THREE.TextureLoader();
    const texBase = './assets/tex/';
    // Country polygons are only needed for reverse lookup/search additions:
    // fetch them alongside the critical assets but do not hold the globe behind them.
    const geoTask = Promise.all([
      fetch('./assets/geo/countries.geojson'),
      fetch('./assets/geo/urumqi-districts.json').catch(() => null),
    ])
      .then(async ([res, uq]) => {
        if (!res.ok) throw new Error('country geometry unavailable');
        decodeCountryGeo(await res.json());
        if (uq && uq.ok) {
          try { decodeUrumqiGeo(await uq.json()); } catch (err) { URUMQI_FEATURES = []; }
        }
        buildSearchIndex();
        refreshPickGeoLabels();
        if (searchOpen) refreshSearch(dom.searchInput.value, true);
      })
      .catch((err) => console.warn('[geo] country data unavailable', err));
    const [gltf, maskRes, dayTex, nightTex, waterTex, topoTex, aliasRes] = await Promise.all([
      (async () => {
        const glb = await loadOnlineGlb('./assets/signal_scene.glb?v=3', (loaded, total) => {
          setLoader(10 + Math.min(50, (loaded / (total || 3448276)) * 50), '载入世界地图 · 地球纹理与轨道构件…');
        });
        return loader.parseAsync(glb, './assets/');
      })(),
      fetch('./assets/land_mask.json'),
      texLoader.loadAsync(`${texBase}earth-blue-marble.jpg?v=2`),
      texLoader.loadAsync(`${texBase}earth-night.jpg?v=2`),
      texLoader.loadAsync(`${texBase}earth-water.png?v=2`),
      texLoader.loadAsync(`${texBase}earth-topology.png?v=2`).catch(() => null),
      fetch('./assets/city_aliases.json').catch(() => null),
    ]);
    if (!maskRes.ok) throw new Error('land mask unavailable');
    decodeLandMask(await maskRes.json());
    texRefs = { day: dayTex, night: nightTex, water: waterTex, topo: topoTex };
    if (aliasRes && aliasRes.ok) {
      try { CITY_ALIASES_EXTRA = await aliasRes.json(); } catch (err) { CITY_ALIASES_EXTRA = {}; }
    }
    setLoader(76, '校准地表数据与昼夜卫星影像…');
    buildScene(gltf);
    const foot = document.querySelector('.footnote');
    if (foot && holoDetail) foot.textContent = `WGS 84 · UTM / MGRS · ${holoDetail.landCount.toLocaleString('en-US')} LAND PARTICLES · ${holoDetail.lightCount.toLocaleString('en-US')} CITY LIGHTS · ${CITIES.length} CITIES · WEBGL 2`;
    setLoader(92, '渲染世界与轨道组件…');
    // let the first frame warm up before fade
    composer.render();
    setLoader(100, '就绪 · 欢迎来到地球 ONLINE');
    bindInput();
    bindUI();
    requestAnimationFrame(() => {
      initialized = true;
      lastFrameMs = performance.now();
      requestAnimationFrame(animate);
    });
    setTimeout(() => dom.loader.classList.add('done'), 480);
    // Prefetch the detailed plane basemap in the background (never blocks boot).
    loadPlanarBasemap();
    setTimeout(loadPlanarCore, 900);
    // expose a tiny read-only probe for automated QA
    window.__holoEarth = {
      state,
      resolve: (lat, lon) => resolvePlace(lat, lon),
      geo: (lat, lon) => geoFromPoint(lat, lon, isLandAt(lat, lon)),
      geoLoaded: () => !!GEO_FEATURES,
      countryAt: (lat, lon) => { const f = countryAt(lat, lon); return f ? { zh: f.zh, en: f.en } : null; },
      project: (lat, lon) => {
        const v = latLonToLocalDir(lat, lon).multiplyScalar(1.0).applyQuaternion(earthGroup.quaternion).multiplyScalar(BASE_R * state.zoom);
        return { x: 640 + v.x, y: CENTER_Y - v.y };
      },
      pick: (lat, lon) => showPick(lat, lon),
      clear: () => clearPick(),
      search: (q) => searchFind(q).items.map((it) => ({ key: it.key, kind: it.kind, zh: it.zh, en: it.en, sub: it.sub, lat: Number(it.lat.toFixed(3)), lon: Number(it.lon.toFixed(3)) })),
      searchSelect: (q) => {
        const it = searchFind(q).items[0];
        if (!it) return null;
        const info = { key: it.key, kind: it.kind, zh: it.zh, en: it.en, sub: it.sub, lat: it.lat, lon: it.lon };
        selectSearchItem(it);
        return info;
      },
      searchSelectByKey: (key) => {
        const it = SEARCH_BY_KEY.get(key);
        if (!it) return null;
        const info = { key: it.key, kind: it.kind, zh: it.zh, en: it.en, sub: it.sub, lat: it.lat, lon: it.lon };
        selectSearchItem(it);
        return info;
      },
      searchState: () => ({ open: searchOpen, active: searchActive, items: searchResults.map((it) => it.zh), recent: [...searchRecent] }),
      layout: () => fitStage(),
      perf: () => ({
        mobile: window.innerWidth <= 760,
        ratio: +((composer && composer.getPixelRatio ? composer.getPixelRatio() : (renderer && renderer.getPixelRatio ? renderer.getPixelRatio() : 0)) || 0).toFixed(3),
        buffer: renderer ? [renderer.domElement.width, renderer.domElement.height] : null,
        frames: renderer && renderer.info && renderer.info.render ? renderer.info.render.frame : null,
        paints: paintCount,
      }),
      reset: () => resetToHome(),
      rotate: (dLon, dLat) => rotateByStep(dLon, dLat),
      setTheme: (t) => applyTheme(t),
      setBrightness: (v) => applyBrightness(v),
      realEarth: () => realEarthMat,
      briefing,
      capture: signalCapture,
      sfx,
      ambience,
      audio: () => ({
        running: ambience.running,
        state: ambience.audio ? (ambience.audio.paused ? 'paused' : 'playing') : 'none',
        gain: ambience.audio ? +ambience.audio.volume.toFixed(4) : 0,
        rms: 0,
        error: ambience.audio && ambience.audio.error ? ambience.audio.error.code : null,
        paused: ambience.audio ? ambience.audio.paused : true,
        currentTime: ambience.audio ? +ambience.audio.currentTime.toFixed(2) : 0,
        duration: ambience.audio && isFinite(ambience.audio.duration) ? +ambience.audio.duration.toFixed(2) : 0,
        readyState: ambience.audio ? ambience.audio.readyState : 0,
        src: ambience.audio ? ambience.audio.currentSrc.split('/').pop() : '',
        index: ambience.index,
        tracks: ambience.tracks.map((t) => t.title),
        label: dom.soundLabel ? dom.soundLabel.textContent : '',
        btnDisabled: dom.soundBtn ? dom.soundBtn.disabled : false,
      }),
      holo: () => (holoDetail ? {
        landCount: holoDetail.landCount,
        lightCount: holoDetail.lightCount,
        landSize: +holoDetail.landMat.size.toFixed(3),
        lightSize: holoDetail.lightMat ? +holoDetail.lightMat.size.toFixed(3) : 0,
        glowSize: holoDetail.lightGlowMat ? +holoDetail.lightGlowMat.size.toFixed(3) : 0,
        landVisible: holoDetail.land.visible,
        lightsVisible: holoDetail.lights ? holoDetail.lights.visible : false,
        landOpacity: holoDetail.landMat.opacity,
        landColor: holoDetail.landMat.color.getHexString(),
      } : null),
      holoRaw: () => holoDetail,
      pickFx: () => (pickFx ? {
        active: pickFx.active,
        visible: pickFx.group.visible,
        pos: pickFx.group.position.toArray(),
        quat: pickFx.group.quaternion.toArray(),
        beamOpacity: pickFx.beamMat.opacity,
        beamVisible: pickFx.beamRoot.visible,
        beamPos: pickFx.beamRoot.position.toArray(),
        beamScaleY: pickFx.beam.scale.y,
        tipY: pickFx.tip.position.y,
        beamScaleZ: pickFx.beam.scale.z,
        tipZ: pickFx.tip.position.z,
        tipOpacity: pickFx.tipMat.opacity,
        ringOpacity: pickFx.rings.map((r) => r.material.opacity),
        ringScale: pickFx.rings.map((r) => r.scale.x),
        age: (pickFx.active ? performance.now() / 1000 - pickFx.t0 : -1),
      } : null),
      view: () => {
        const inv = new THREE.Quaternion().copy(earthGroup.quaternion).invert();
        return localDirToLatLon(new THREE.Vector3(0, 0, 1).applyQuaternion(inv));
      },
      ready: () => initialized,
      materials: materialRefs,
      tune: (opts = {}) => {
        if (opts.bloom && bloomPass) {
          if (opts.bloom.strength !== undefined) bloomPass.strength = opts.bloom.strength;
          if (opts.bloom.radius !== undefined) bloomPass.radius = opts.bloom.radius;
          if (opts.bloom.threshold !== undefined) bloomPass.threshold = opts.bloom.threshold;
        }
        if (opts.exposure !== undefined) renderer.toneMappingExposure = opts.exposure;
        if (opts.materials) {
          for (const [name, props] of Object.entries(opts.materials)) {
            const m = materialRefs[name];
            if (!m) continue;
            for (const [k, v] of Object.entries(props)) {
              if (k === 'color' || k === 'emissive') m[k].set(v);
              else m[k] = v;
            }
            if (props.emissiveIntensity !== undefined) {
              if (name === 'M_DotAmber') pulseRefs.dotAmber = props.emissiveIntensity;
              if (name === 'M_Lens') pulseRefs.lens = props.emissiveIntensity;
              if (name === 'M_AmberGlow') pulseRefs.amberGlow = props.emissiveIntensity;
            }
          }
        }
        if (opts.lights && lightsRef) {
          for (const [name, val] of Object.entries(opts.lights)) {
            if (lightsRef[name]) lightsRef[name].intensity = val;
          }
        }
        if (opts.atmosphere && atmosphere) {
          if (opts.atmosphere.intensity !== undefined) { pulseRefs.atmo = opts.atmosphere.intensity; atmosphere.material.uniforms.uIntensity.value = opts.atmosphere.intensity; }
          if (opts.atmosphere.power !== undefined) atmosphere.material.uniforms.uPower.value = opts.atmosphere.power;
        }
        return true;
      },
    };
  } catch (err) {
    console.error('[HOLO-EARTH] boot failed', err);
    showFatal('当前浏览器未能启动 WebGL 2，或三维资源未能载入。\n请使用最新版 Chrome / Edge 并确认硬件加速已开启，通过本地 HTTP 服务打开本页面。');
  }
}
boot();
