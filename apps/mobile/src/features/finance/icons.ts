import {
  Banknote,
  Briefcase,
  Car,
  CircleEllipsis,
  Clapperboard,
  CreditCard,
  Gift,
  GraduationCap,
  HandHeart,
  HeartPulse,
  Landmark,
  Laptop,
  type LucideIcon,
  Receipt,
  Repeat,
  ShoppingBag,
  Smartphone,
  Tag,
  Utensils,
} from "lucide-react-native";

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  utensils: Utensils,
  car: Car,
  "shopping-bag": ShoppingBag,
  receipt: Receipt,
  clapperboard: Clapperboard,
  "heart-pulse": HeartPulse,
  "graduation-cap": GraduationCap,
  repeat: Repeat,
  landmark: Landmark,
  "hand-heart": HandHeart,
  "circle-ellipsis": CircleEllipsis,
  briefcase: Briefcase,
  laptop: Laptop,
  gift: Gift,
  tag: Tag,
};

export const categoryIcon = (name: string | undefined): LucideIcon => CATEGORY_ICONS[name ?? ""] ?? Tag;

const WALLET_ICONS: Record<string, LucideIcon> = {
  cash: Banknote,
  bank: Landmark,
  e_wallet: Smartphone,
  credit_card: CreditCard,
};

export const walletIcon = (type: string | null | undefined): LucideIcon =>
  WALLET_ICONS[type ?? ""] ?? Landmark;
