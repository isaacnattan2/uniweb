const foodStoreCategory = /^(alimentacao|alimentos( e bebidas)?|comida( .+)?|bebidas?|restaurantes?|lanchonetes?|hamburguerias?|pizzarias?|padarias?|confeitarias?|docerias?|cafeterias?|cafes?|sorveterias?|acaiterias?|pastelarias?|marmitarias?|churrascarias?|bistros?|salgados)$/;
const foodProductCategory = /^(alimentacao|alimentos( e bebidas)?|comida( .+)?|bebidas?|pratos?( .+)?|lanches?|hamburguer(es)?|pizzas?|massas?|marmitas?|grelhados?|carnes?|peixes?|saladas?|sopas?|sanduiches?|petiscos?|salgados?|porcoes|acompanhamentos?|sobremesas?|doces?|bolos?|paes|pao|cafes?|sorvetes?|acai|sucos?)$/;

const apparelStoreCategory = /^(roupas?|vestuario|moda( .+)?|boutiques?|confeccoes?|calcados?|lingerie|acessorios de moda)$/;
const apparelProductCategory = /^(roupas?( .+)?|vestuario|moda( .+)?|calcados?|lingerie|acessorios de moda|camisetas?|camisas?|blusas?|calcas?|vestidos?|saias?|bermudas?|shorts?|casacos?|jaquetas?|moletons?|tenis|sapatos?|sandalias?|bolsas?|cintos?|bones?|meias?)$/;

export const shopSegments = {
  food: {
    path: '/shop/comida',
    brand: 'Uni · Comida',
    title: 'O que vamos comer hoje?',
    description: 'Descubra restaurantes, lanchonetes e pratos para a sua próxima refeição.',
    image: '/food/hero.jpg',
    action: 'Explorar cardápios',
    products: 'Pratos',
    stores: 'Restaurantes e lanchonetes',
    emptyProducts: 'Nenhum prato encontrado.',
    storeLink: 'Ver cardápio',
    storeCategory: foodStoreCategory,
    productCategory: foodProductCategory,
  },
  apparel: {
    path: '/shop/vestuario',
    brand: 'Uni · Vestuário',
    title: 'Moda para o seu dia a dia',
    description: 'Explore roupas, calçados e acessórios das lojas do marketplace.',
    image: '/vestuario/hero.jpg',
    action: 'Explorar peças',
    products: 'Peças',
    stores: 'Lojas de vestuário',
    emptyProducts: 'Nenhuma peça encontrada.',
    storeLink: 'Ver loja',
    storeCategory: apparelStoreCategory,
    productCategory: apparelProductCategory,
  },
} as const;

export type ShopSegment = keyof typeof shopSegments;

export function isSegmentShopDestination(destination: unknown): destination is string {
  return typeof destination === 'string' &&
    Object.values(shopSegments).some(({ path }) => destination.split(/[?#]/, 1)[0] === path);
}
