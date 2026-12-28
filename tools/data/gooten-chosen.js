/* The Gooten products the owner chose to sell (2026-12-15: 174 picks cut to
 * 76; "keep bedding, tablecloths and curtains; re-add the denim jacket";
 * 2026-12-28: posters and acrylic prints off, Signs365 makes them faster). Owner, 2026-12-26: "make sure that all products are available in
 * the designer not just the blankets" -- the Gooten page adds every one of
 * them (tools/lib/gooten-orders.js). [Gooten product id, name, shelf]. */
/* Where each one sits in the shop: its group's slug, then any leaf under it
 * (tools/data/category-tree.js). Owner, 2026-12-26: new shelves Wall Art,
 * Gifts & Accessories and Pets, and stickers on a shelf of their own ("stickers
 * may need to be their own product"). The switch-on on the Gooten page files a
 * product here; categorise-products.js keeps it there. */
const DRINK = ['custom-mugs-drinkware'];
const HOME = ['custom-pillows-home-decor'];
const BAGS = ['custom-tote-bags'];
const BABY = ['custom-kids-youth-apparel', 'custom-baby-onesies'];
const HOODIE = ['custom-hoodies-sweatshirts', 'custom-pullover-hoodies'];
const CREW = ['custom-hoodies-sweatshirts', 'custom-crewneck-sweatshirts'];
const WOMEN = ['custom-womens-apparel'];
/* Gooten makes it in women's sizes only. */
const DENIM = ['custom-womens-apparel', 'custom-womens-polos', 'custom-business-apparel', 'custom-jackets-vests'];
const ART = ['custom-wall-art'];
const GIFTS = ['custom-gifts-accessories'];
const STICKERS = ['custom-stickers'];
const PETS = ['custom-pets'];

module.exports = Object.freeze([
  [188, "Magic Mugs", DRINK],
  [419, "Enamel Camp Mugs", DRINK],
  [412, "Jumbo Mugs", DRINK],
  [408, "Stainless Steel Travel Mugs", DRINK],
  [417, "White Skinny Tumblers", DRINK],
  [273, "Stemless Wine Tumblers", DRINK],
  [370, "Kensington Tritan Sport Bottles", DRINK],
  [369, "CamelBak Eddy+ Kids Bottles", DRINK],
  [457, "Flasks", DRINK],
  [272, "Pint Glasses", DRINK],
  [376, "Stemless Wine Glasses", DRINK],
  [364, "Shot Glasses", DRINK],
  [375, "Soda Can Glasses", DRINK],
  [232, "Bottle and Can Coolers", DRINK],
  [373, "Slim Can Coolers", DRINK],
  [78, "Fleece Blankets", HOME],
  [193, "Fleece Sherpa Blankets", HOME],
  [99, "Woven Blankets", HOME],
  [93, "Throw Pillows", HOME],
  [135, "Bath Towels", HOME],
  [89, "Shower Curtains", HOME],
  [79, "Coasters", HOME],
  [136, "Tea Towels", HOME],
  [218, "Table Runners", HOME],
  [123, "Glass Cutting Boards", HOME],
  [380, "Area Rugs", HOME],
  [249, "Indoor/Outdoor Floor Mats", HOME],
  [164, "Tapestries", HOME],
  [290, "Yard Flags", HOME],
  [438, "Wood Signs", HOME],
  [423, "Golf Towels", GIFTS],
  [189, "Porcelain Ornaments", HOME],
  [452, "Wood Ornaments", HOME],
  [250, "Christmas Stockings", HOME],
  [378, "Wrapping Paper", HOME],
  [427, "Bed Coverlets", HOME],
  [255, "Comforters", HOME],
  [81, "Duvet Covers", HOME],
  [171, "Tablecloths", HOME],
  [263, "Curtains", HOME],
  [455, "AOP Tote Bags", BAGS],
  [257, "Backpacks", BAGS],
  [278, "Fanny Packs", BAGS],
  [231, "Cosmetic Bags", BAGS],
  [277, "Lunch Bags", BAGS],
  [357, "Laptop Sleeves", BAGS],
  [229, "Baby Bibs", BABY],
  [238, "Burp Cloths", BABY],
  [258, "Swaddle Blankets", BABY],
  [264, "Hooded Baby Towels", BABY],
  [237, "Sherpa Blankets (Infant Sizes)", BABY],
  [280, "All-Over Print Pullover Hoodies", HOODIE],
  [281, "All-Over Print Sweatshirts", CREW],
  [179, "Leggings", WOMEN],
  [387, "Denim Jackets", DENIM],
  [43, "Canvas Wraps", ART],
  [289, "Framed Prints", ART],
  [42, "Metal Prints", ART],
  [208, "Kiss Cut Stickers", STICKERS],
  [174, "Magnets", GIFTS],
  [432, "Car Magnets", GIFTS],
  [124, "Puzzles", GIFTS],
  [62, "Mousepads", GIFTS],
  [66, "Notebooks", GIFTS],
  [143, "Wall Calendars", GIFTS],
  [76, "Folded Cards", GIFTS],
  [57, "Phone Cases", GIFTS],
  [384, "Key Chains", GIFTS],
  [155, "Bandanas", GIFTS],
  [400, "Yoga Mat", GIFTS],
  [327, "All-Over Print Socks", GIFTS],
  [170, "Pet Bandanas", PETS],
  [101, "Pet Bowls", PETS],
  [139, "Dog Beds", PETS],
].map(([id, name, shelf]) => Object.freeze({ id, name, shelf: Object.freeze(shelf) })));
