export type HogwartsHouse = "gryffindor" | "slytherin" | "ravenclaw" | "hufflepuff";

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  house: HogwartsHouse;
  roleTitle: string;
  isAdmin: boolean;
  mustChangePassword: boolean;
}

export interface ManagedUser extends AuthUser {
  active: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface PublicWizardItem {
  username: string;
  displayName: string;
  house: HogwartsHouse;
  roleTitle: string;
}

export interface HouseMeta {
  id: HogwartsHouse;
  name: string;
  englishName: string;
  motto: string;
  traits: string;
  animal: string;
  emoji: string;
  primaryHex: string;
  secondaryHex: string;
  badgeClass: string;
  sidebarAccentClass: string;
  ringClass: string;
  glowStyle: string;
}

export const HOGWARTS_HOUSES: Record<HogwartsHouse, HouseMeta> = {
  gryffindor: {
    id: "gryffindor",
    name: "Grifinória",
    englishName: "Gryffindor",
    motto: "Coragem, ousadia e determinação",
    traits: "Audácia & Liderança",
    animal: "Leão",
    emoji: "🦁",
    primaryHex: "#740001",
    secondaryHex: "#D3A625",
    badgeClass: "bg-[#740001]/15 text-[#740001] border-[#D3A625]/60",
    sidebarAccentClass: "bg-[#740001]/35 text-[#F5D073] border-[#D3A625]/45",
    ringClass: "ring-[#D3A625]/60",
    glowStyle: "0 0 28px rgba(211, 166, 37, 0.25)",
  },
  ravenclaw: {
    id: "ravenclaw",
    name: "Corvinal",
    englishName: "Ravenclaw",
    motto: "Espírito sem limites é o maior tesouro",
    traits: "Sabedoria & Análise",
    animal: "Águia",
    emoji: "🦅",
    primaryHex: "#0E1A40",
    secondaryHex: "#946B2D",
    badgeClass: "bg-[#0E1A40]/12 text-[#0E1A40] border-[#5D8AA8]/50",
    sidebarAccentClass: "bg-[#1B3168]/45 text-[#93C5FD] border-[#60A5FA]/40",
    ringClass: "ring-[#60A5FA]/50",
    glowStyle: "0 0 28px rgba(96, 165, 250, 0.22)",
  },
  hufflepuff: {
    id: "hufflepuff",
    name: "Lufa-Lufa",
    englishName: "Hufflepuff",
    motto: "Justos, leais e incansáveis no trabalho",
    traits: "Lealdade & Precisão",
    animal: "Texugo",
    emoji: "🦡",
    primaryHex: "#B45309",
    secondaryHex: "#ECB939",
    badgeClass: "bg-[#ECB939]/20 text-[#78350F] border-[#D97706]/45",
    sidebarAccentClass: "bg-[#92400E]/40 text-[#FDE68A] border-[#F59E0B]/45",
    ringClass: "ring-[#F59E0B]/55",
    glowStyle: "0 0 28px rgba(236, 185, 57, 0.28)",
  },
  slytherin: {
    id: "slytherin",
    name: "Sonserina",
    englishName: "Slytherin",
    motto: "Astúcia, ambição e excelência operacional",
    traits: "Estratégia & Foco",
    animal: "Serpente",
    emoji: "🐍",
    primaryHex: "#1A472A",
    secondaryHex: "#AAAAAA",
    badgeClass: "bg-[#1A472A]/15 text-[#1A472A] border-[#2A623D]/45",
    sidebarAccentClass: "bg-[#1A472A]/45 text-[#6EE7B7] border-[#34D399]/40",
    ringClass: "ring-[#34D399]/50",
    glowStyle: "0 0 28px rgba(52, 211, 153, 0.22)",
  },
};

export const AUTHORIZED_WIZARDS: {
  username: string;
  displayName: string;
  defaultHouse: HogwartsHouse;
  roleTitle: string;
}[] = [
  {
    username: "yuri",
    displayName: "Yuri",
    defaultHouse: "gryffindor",
    roleTitle: "Gestão & Operações",
  },
  {
    username: "zenaide",
    displayName: "Zenaide",
    defaultHouse: "ravenclaw",
    roleTitle: "Control Desk",
  },
  {
    username: "jannekeli",
    displayName: "Jannekeli",
    defaultHouse: "hufflepuff",
    roleTitle: "Control Desk",
  },
  {
    username: "diniz",
    displayName: "Diniz",
    defaultHouse: "slytherin",
    roleTitle: "Operações Call Center",
  },
];

export const WIZARDING_QUOTES: { quote: string; author: string }[] = [
  {
    quote: "A felicidade pode ser encontrada mesmo nas horas mais difíceis, se você se lembrar de acender a luz.",
    author: "Alvo Dumbledore",
  },
  {
    quote: "Eu juro solenemente não fazer nada de bom.",
    author: "Mapa do Maroto",
  },
  {
    quote: "São as nossas escolhas que revelam o que realmente somos, muito mais do que as nossas qualidades.",
    author: "Alvo Dumbledore",
  },
  {
    quote: "Trabalhar duro é importante, mas existe algo ainda mais importante: acreditar em si mesmo.",
    author: "Harry Potter",
  },
  {
    quote: "O tempo não espera ninguém — por isso usamos o Vira-Tempo na escala 5×2.",
    author: "Hermione Granger",
  },
];
