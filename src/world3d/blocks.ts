// DUST ObjectType IDs and colours (matches packages/world/src/types/ObjectType.sol).

export const AIR = 1
export const WATER = 2

const FLORA = new Set([
  // Flowers, grasses, vines, mushrooms, bushes, crops, saplings, seeds, coral, torch
  70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81,
  82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 99,
  101, 102, 103, 112,
  134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144,
  152,
])

const TRANSLUCENT = new Set([
  WATER, 110, // Ice
  318, 319, 320, 323, 325, 329, 330, 332, 333, 334, // Glass variants
])

export const isEmpty = (id: number) => id <= AIR || id >= 32768
export const isWater = (id: number) => id === WATER
export const isFlora = (id: number) => FLORA.has(id)
export const isOpaqueCube = (id: number) => !isEmpty(id) && !FLORA.has(id) && !TRANSLUCENT.has(id)

// [top, side, bottom] hex colours for blocks with distinct faces
const MULTI: Record<number, [number, number, number]> = {
  21: [0x63ab48, 0x6f8446, 0x7c583b], // Grass
  24: [0x6d5034, 0x75563a, 0x7c583b], // Podzol
  25: [0xa58c56, 0x866744, 0x7c583b], // DirtPath
  28: [0x6b492e, 0x7c583b, 0x7c583b], // Farmland
  29: [0x4c321e, 0x694930, 0x694930], // WetFarmland
  50: [0xa98856, 0x6c5031, 0xa98856], // OakLog
  51: [0xc8ba93, 0xd8d3c8, 0xc8ba93], // BirchLog
  52: [0x9f794d, 0x594429, 0x9f794d], // JungleLog
  53: [0xb98d7e, 0x4b3339, 0xb98d7e], // SakuraLog
  54: [0xa65d38, 0x696259, 0xa65d38], // AcaciaLog
  55: [0x7c5c38, 0x43301d, 0x7c5c38], // SpruceLog
  56: [0x5d462b, 0x3b2c1a, 0x5d462b], // DarkOakLog
  57: [0x7d3a32, 0x544233, 0x7d3a32], // MangroveLog
  94: [0xcf7a24, 0xd98429, 0xb86a1d], // Pumpkin
  95: [0x7aa337, 0x6b942e, 0x6b942e], // Melon
  149: [0xa67946, 0x7e5832, 0x7e5832], // Workbench
  151: [0x707478, 0x5a5e63, 0x5a5e63], // Furnace
}

const SINGLE: Record<number, number> = {
  2: 0x2e82cc, // Water
  3: 0x3b3e45, // Bedrock
  4: 0x878c92, // Stone
  5: 0x4f535b, // Deepslate
  6: 0x9e6e5b, // Granite
  7: 0x70746c, // Tuff
  8: 0xe3e3dd, // Calcite
  9: 0x4c4c53, // Basalt
  10: 0x44444b, // SmoothBasalt
  11: 0x8b8f90, // Andesite
  12: 0xcfd2d4, // Diorite
  13: 0x7a7e82, // Cobblestone
  14: 0x677f5f, // MossyCobblestone
  15: 0x241c35, // Obsidian
  16: 0x8c7362, // Dripstone
  17: 0x2e2c33, // Blackstone
  18: 0x494c54, // CobbledDeepslate
  19: 0x8e62be, // Amethyst
  20: 0xf4cf70, // Glowstone
  22: 0x7e593c, // Dirt
  23: 0x55843b, // Moss
  26: 0x454144, // Mud
  27: 0x8c6d53, // PackedMud
  30: 0x7f786d, // UnrevealedOre
  31: 0x918c87, // Gravel
  32: 0xdfd09c, // Sand
  33: 0xc76e37, // RedSand
  34: 0xd7c690, // Sandstone
  35: 0xbd6530, // RedSandstone
  36: 0x9fa6b3, // Clay
  37: 0x985e44, // Terracotta
  38: 0x4d3324, // BrownTerracotta
  39: 0xa25426, // OrangeTerracotta
  40: 0xd2b2a1, // WhiteTerracotta
  41: 0x876b62, // LightGrayTerracotta
  42: 0xba8523, // YellowTerracotta
  43: 0x8f3d2f, // RedTerracotta
  44: 0x716d8a, // LightBlueTerracotta
  45: 0x575b5b, // CyanTerracotta
  46: 0x251710, // BlackTerracotta
  47: 0x764656, // PurpleTerracotta
  48: 0x4a3c5b, // BlueTerracotta
  49: 0x96586d, // MagentaTerracotta
  58: 0x428435, // OakLeaf
  59: 0x629246, // BirchLeaf
  60: 0x388028, // JungleLeaf
  61: 0xe89eb7, // SakuraLeaf
  62: 0x315c3a, // SpruceLeaf
  63: 0x568235, // AcaciaLeaf
  64: 0x336829, // DarkOakLeaf
  65: 0x4f8a39, // AzaleaLeaf
  66: 0x6d9352, // FloweringAzaleaLeaf
  67: 0x4a7b34, // MangroveLeaf
  68: 0x554231, // MangroveRoots
  69: 0x4b403c, // MuddyMangroveRoots
  70: 0xd46ba8, // AzaleaFlower
  71: 0x6c85df, // BellFlower
  72: 0xf0d23a, // DandelionFlower
  73: 0xf08c32, // DaylilyFlower
  74: 0xb985d8, // LilacFlower
  75: 0xd43737, // RoseFlower
  76: 0xf46122, // FireFlower
  77: 0x588ee6, // MorninggloryFlower
  78: 0xe898be, // PeonyFlower
  79: 0x8b4be2, // Ultraviolet
  80: 0xf5cb2c, // SunFlower
  81: 0x70b243, // FlyTrap
  82: 0x579e3e, // FescueGrass
  83: 0x63a644, // SwitchGrass
  84: 0x3f7b2f, // VinesBush
  85: 0x3b742c, // IvyVine
  86: 0x5c9c3d, // HempBush
  87: 0xe2b73c, // GoldenMushroom
  88: 0xcf3c34, // RedMushroom
  89: 0x4d7d34, // CoffeeBush
  90: 0xc9424d, // StrawberryBush
  91: 0xb8385c, // RaspberryBush
  92: 0xd8bd55, // Wheat
  93: 0xeae7df, // CottonBush
  96: 0xc63832, // RedMushroomBlock
  97: 0x916d52, // BrownMushroomBlock
  98: 0xd6cfc2, // MushroomStem
  99: 0x69a63b, // BambooBush
  100: 0x4b8734, // Cactus
  101: 0xe06b8b, // Coral
  102: 0xd684b8, // SeaAnemone
  103: 0x468854, // Algae
  104: 0xd8c348, // HornCoralBlock
  105: 0xc93f3b, // FireCoralBlock
  106: 0x3862c8, // TubeCoralBlock
  107: 0xb548a8, // BubbleCoralBlock
  108: 0xd46aa4, // BrainCoralBlock
  109: 0xf4f8fa, // Snow
  110: 0x98c5ec, // Ice
  111: 0xe8611c, // Lava
  112: 0xe3e5e8, // SpiderWeb
  113: 0xe3decb, // Bone
  114: 0x494c50, // CoalOre
  115: 0xb86f4c, // CopperOre
  116: 0xb59782, // IronOre
  117: 0xe5c04a, // GoldOre
  118: 0x5cd8d0, // DiamondOre
  119: 0x49a8e6, // NeptuniumOre
  120: 0xa4804e, // TextSign
  121: 0xb4905a, // OakPlanks
  122: 0xcab987, // BirchPlanks
  123: 0xa97a54, // JunglePlanks
  124: 0xe2b2ad, // SakuraPlanks
  125: 0x795936, // SprucePlanks
  126: 0xb46338, // AcaciaPlanks
  127: 0x4b331e, // DarkOakPlanks
  128: 0x7b3832, // MangrovePlanks
  129: 0xc26c49, // CopperBlock
  130: 0xdadce0, // IronBlock
  131: 0xf2cb45, // GoldBlock
  132: 0x62ebe2, // DiamondBlock
  133: 0x3a8ce0, // NeptuniumBlock
  145: 0x5cc4f2, // ForceField
  146: 0x9c6b34, // Chest
  147: 0x62b8a8, // SpawnTile
  148: 0xc4453c, // Bed
  150: 0x55d4b8, // Powerstone
  152: 0xfad665, // Torch
  153: 0x4c532a, // GreenTerracotta
  154: 0xa24e4f, // PinkTerracotta
  155: 0x677635, // LimeTerracotta
  156: 0x3a2a24, // GrayTerracotta
  256: 0x7a7a7e, // Stonecutter
  257: 0x808488, // StoneBricks
  258: 0x6d7169, // TuffBricks
  259: 0x4a4d54, // DeepslateBricks
  318: 0xcde8f5, // Glass
  385: 0x9b5244, // BrickBlock
  386: 0x896d56, // MudBricks
  389: 0x8c9298, // Lodestone
}

function fallbackColor(id: number): number {
  if (id >= 134 && id <= 144) return 0x569c3c // Seeds & saplings
  if (id >= 260 && id <= 283) return 0x84878a // Stonecutter variants
  if (id >= 319 && id <= 334) return 0xb8dcf0 // Tinted glass
  if (id >= 352 && id <= 383) {
    const palette = [
      0xe6e8e8, 0xd87426, 0xb846a8, 0x5a9cd6, 0xe4c235, 0x6cb834, 0xdc7ea0, 0x4c5054,
      0x8e9292, 0x2c8294, 0x7238a8, 0x3644a4, 0x664228, 0x4c682a, 0x9e322c, 0x1e2024,
    ]
    return palette[(id - 352) % 16]
  }
  const h = ((id * 97) % 360) / 360
  const r = Math.round((0.5 + 0.25 * Math.cos(h * 6.28)) * 255)
  const g = Math.round((0.5 + 0.25 * Math.cos((h - 0.33) * 6.28)) * 255)
  const b = Math.round((0.5 + 0.25 * Math.cos((h - 0.66) * 6.28)) * 255)
  return (r << 16) | (g << 8) | b
}

// faceDir: 0=+X, 1=-X, 2=+Y (top), 3=-Y (bottom), 4=+Z, 5=-Z
export function blockColor(id: number, faceDir: number): number {
  const m = MULTI[id]
  if (m) return faceDir === 2 ? m[0] : faceDir === 3 ? m[2] : m[1]
  return SINGLE[id] ?? fallbackColor(id)
}
