export const W = 13;
export const H = 17;
export const N = W * H;

export const PREP = 15;
export const RAID = 300;
export const LAST = 60;
export const ARM = 1.5;

export const LABOR_MAX = 10;
export const LABOR_START = 9;
export const LABOR_RATE = 1 / 2.5;
export const LOST_TOOL_BOOST = 0.2;
export const TRUTH_REWARD = 3;
export const CLEAR_BONUS = 3;

export const THIEF_SPEED = 2.2;
export const THIEF_R = 0.27;
export const CARRY_SLOW = 0.13;
export const TORCH_BURN = 1 / 18;
export const TORCH_REST = 1 / 22;
export const TORCH_R = 5.2;
export const DARK_R = 1.9;
export const GLASS_TIME = 3;
export const GLASS_N = 2;
export const DOWN_TIME = 5;
/** Đào một cổ vật mất chừng này giây, và Vua nghe thấy tiếng đào. */
export const DIG = 3.5;

export const CHU = 0, GO = 1, CAY = 2, NUOC = 3, RAN = 4, DA = 5;

export interface Tool {
  id: number; name: string; cost: number; cap: number;
  relic: string; fate: string; erased: string; color: string;
}

export const TOOLS: Tool[] = [
  { id: CHU, name: 'Khắc chữ', cost: 1, cap: 3, relic: 'Nghiên Mực', color: '#ff7a4d',
    fate: 'Mũi tên "lối này an toàn". Thật hay dối là do Vua.', erased: 'Mọi chữ khắc tan biến' },
  { id: GO, name: 'Sàn gỗ', cost: 1, cap: 6, relic: 'Rìu Đồng', color: '#e8b04e',
    fate: 'Mục nát sau nghìn năm. Bước lên là sập.', erased: 'Mọi sàn gỗ tan biến' },
  { id: CAY, name: 'Cây non', cost: 2, cap: 3, relic: 'Cành Vàng', color: '#7fd17a',
    fate: 'Thành cổ thụ chắn lối, nhưng rễ phá nứt tường bên cạnh.', erased: 'Mọi cổ thụ tan biến' },
  { id: NUOC, name: 'Rãnh nước', cost: 3, cap: 2, relic: 'Bình Rồng', color: '#58c4e6',
    fate: 'Thành sông ngầm: làm chậm, dập đuốc, nuôi cây gần đó to gấp đôi.', erased: 'Mọi dòng sông cạn khô' },
  { id: RAN, name: 'Đôi rắn', cost: 3, cap: 2, relic: 'Vòng Rắn', color: '#c98bf0',
    fate: 'Thành ổ rắn săn người trong bóng tối. Sợ ánh đuốc.', erased: 'Mọi con rắn biến mất' },
  { id: DA, name: 'Tường đá', cost: 4, cap: 4, relic: 'Ngọc Tỷ', color: '#d9dee6',
    fate: 'Nghìn năm vẫn đứng. Không được bịt kín mọi lối.', erased: 'Mọi tường đá tan thành bụi' },
];

export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];
export const cx = (c: number) => c % W;
export const cy = (c: number) => (c / W) | 0;
export const cell = (x: number, y: number) => y * W + x;
export const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
