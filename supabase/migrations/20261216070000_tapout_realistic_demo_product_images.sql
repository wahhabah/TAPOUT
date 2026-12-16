update public.stores
set image_url = case id
      when 'mug-studio' then '/images/catalog/product-sea-glass-mug.jpg'
      when 'paper-trail-books' then '/images/catalog/product-coffee-book.jpg'
      when 'harvest-market' then '/images/catalog/product-ripe-dates.jpg'
    end,
    updated_at = now()
where id in ('mug-studio', 'paper-trail-books', 'harvest-market');

update public.products
set image_url = case id
      when 'mug-sea-glass' then '/images/catalog/product-sea-glass-mug.jpg'
      when 'mug-coastal-tumbler' then '/images/catalog/product-coastal-tumbler.jpg'
      when 'mug-sandstone-espresso-pair' then '/images/catalog/product-espresso-pair.jpg'
      when 'book-little-coffee' then '/images/catalog/product-coffee-book.jpg'
      when 'book-pearl-diver-notebook' then '/images/catalog/product-pearl-notebook.jpg'
      when 'book-slow-living' then '/images/catalog/product-slow-living-book.jpg'
      when 'grocery-ripe-dates' then '/images/catalog/product-ripe-dates.jpg'
      when 'grocery-olive-oil' then '/images/catalog/product-olive-oil.jpg'
      when 'grocery-garden-tomatoes' then '/images/catalog/product-garden-tomatoes.jpg'
    end,
    updated_at = now()
where id in (
  'mug-sea-glass',
  'mug-coastal-tumbler',
  'mug-sandstone-espresso-pair',
  'book-little-coffee',
  'book-pearl-diver-notebook',
  'book-slow-living',
  'grocery-ripe-dates',
  'grocery-olive-oil',
  'grocery-garden-tomatoes'
);
