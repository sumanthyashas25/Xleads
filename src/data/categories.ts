import {CategoryDefinition, CategoryGroup} from '../types/leads';

export const CATEGORY_GROUPS: CategoryGroup[] = [
  'Healthcare',
  'Beauty',
  'Food',
  'Construction',
  'Industrial',
  'Automotive',
  'Education',
  'Retail',
  'Services',
];

export const DEFAULT_SELECTED_CATEGORY_IDS = [
  'cat-cafes',
  'cat-clothing',
  'cat-product-brands',
  'cat-restaurants',
];

export const BUILTIN_CATEGORIES: CategoryDefinition[] = [
  // Healthcare
  {
    id: 'cat-dental-clinics',
    name: 'Dental clinics',
    group: 'Healthcare',
    recommendedServices: ['Website design', 'SEO', 'Social media management', 'Advertising creatives'],
  },
  {
    id: 'cat-hospitals',
    name: 'Hospitals',
    group: 'Healthcare',
    recommendedServices: ['Website design', 'SEO', 'Video content creation', 'Marketing strategy'],
  },
  {
    id: 'cat-general-clinics',
    name: 'General clinics',
    group: 'Healthcare',
    recommendedServices: ['Website design', 'SEO', 'Digital marketing', 'Brand identity design'],
  },
  {
    id: 'cat-diagnostic-centres',
    name: 'Diagnostic centres',
    group: 'Healthcare',
    recommendedServices: ['Website design', 'SEO', 'Digital marketing', 'Graphic design'],
  },
  {
    id: 'cat-physiotherapy',
    name: 'Physiotherapy centres',
    group: 'Healthcare',
    recommendedServices: ['Website design', 'Social media content creation', 'Video content creation', 'SEO'],
  },
  {
    id: 'cat-veterinary',
    name: 'Veterinary clinics',
    group: 'Healthcare',
    recommendedServices: ['Website design', 'Social media management', 'SEO', 'Logo design'],
  },
  {
    id: 'cat-pharmacies',
    name: 'Pharmacies',
    group: 'Healthcare',
    recommendedServices: ['Digital marketing', 'SEO', 'Brand identity design'],
  },

  // Beauty & Wellness
  {
    id: 'cat-beauty-salons',
    name: 'Beauty salons',
    group: 'Beauty',
    recommendedServices: ['Social media marketing', 'Social media content creation', 'Video editing', 'Website design'],
  },
  {
    id: 'cat-spas',
    name: 'Spas',
    group: 'Beauty',
    recommendedServices: ['Website design', 'Brand identity design', 'Advertising creatives', 'Social media management'],
  },
  {
    id: 'cat-bridal-makeup',
    name: 'Bridal makeup artists',
    group: 'Beauty',
    recommendedServices: ['Social media content creation', 'Video content creation', 'Website design', 'Brand identity design'],
  },
  {
    id: 'cat-makeup-studios',
    name: 'Makeup studios',
    group: 'Beauty',
    recommendedServices: ['Social media marketing', 'Video editing', 'Brand identity design', 'Website design'],
  },
  {
    id: 'cat-gyms',
    name: 'Gyms',
    group: 'Beauty',
    recommendedServices: ['Video content creation', 'Advertising creatives', 'Social media marketing', 'Website design'],
  },
  {
    id: 'cat-fitness-centres',
    name: 'Fitness centres',
    group: 'Beauty',
    recommendedServices: ['Social media marketing', 'Video editing', 'Website design', 'SEO'],
  },
  {
    id: 'cat-yoga-studios',
    name: 'Yoga studios',
    group: 'Beauty',
    recommendedServices: ['Website design', 'Social media management', 'Video content creation', 'Brand identity design'],
  },

  // Food & Hospitality
  {
    id: 'cat-restaurants',
    name: 'Restaurants',
    group: 'Food',
    recommendedServices: ['Social media content creation', 'Video editing', 'Graphic design', 'Website design'],
  },
  {
    id: 'cat-cafes',
    name: 'Cafés',
    group: 'Food',
    recommendedServices: ['Social media marketing', 'Social media content creation', 'Brand identity design', 'Video content creation'],
  },
  {
    id: 'cat-bakeries',
    name: 'Bakeries',
    group: 'Food',
    recommendedServices: ['Brand identity design', 'Social media content creation', 'Graphic design', 'Website design'],
  },
  {
    id: 'cat-catering',
    name: 'Catering services',
    group: 'Food',
    recommendedServices: ['Website design', 'SEO', 'Graphic design', 'Advertising creatives'],
  },
  {
    id: 'cat-hotels',
    name: 'Hotels',
    group: 'Food',
    recommendedServices: ['Website design', 'SEO', 'Video content creation', 'Digital marketing'],
  },
  {
    id: 'cat-resorts',
    name: 'Resorts',
    group: 'Food',
    recommendedServices: ['Website design', 'Video content creation', 'Digital marketing', 'Advertising creatives'],
  },

  // Construction & Real Estate
  {
    id: 'cat-interior-designers',
    name: 'Interior designers',
    group: 'Construction',
    recommendedServices: ['Website design', 'Brand identity design', 'Video content creation', 'Social media marketing'],
  },
  {
    id: 'cat-architects',
    name: 'Architects',
    group: 'Construction',
    recommendedServices: ['Website design', 'Brand identity design', 'SEO', 'Video content creation'],
  },
  {
    id: 'cat-construction',
    name: 'Construction companies',
    group: 'Construction',
    recommendedServices: ['Website design', 'Brand identity design', 'Marketing strategy', 'SEO'],
  },
  {
    id: 'cat-real-estate',
    name: 'Real estate agencies',
    group: 'Construction',
    recommendedServices: ['Website design', 'Digital marketing', 'Advertising creatives', 'Video content creation'],
  },
  {
    id: 'cat-property-developers',
    name: 'Property developers',
    group: 'Construction',
    recommendedServices: ['Website design', 'Advertising creatives', 'Video content creation', 'Marketing strategy'],
  },
  {
    id: 'cat-furniture-stores',
    name: 'Furniture stores',
    group: 'Construction',
    recommendedServices: ['Website design', 'Social media marketing', 'Advertising creatives', 'SEO'],
  },
  {
    id: 'cat-granite-dealers',
    name: 'Granite dealers',
    group: 'Construction',
    recommendedServices: ['Website design', 'SEO', 'Digital marketing', 'Graphic design'],
  },
  {
    id: 'cat-marble-dealers',
    name: 'Marble dealers',
    group: 'Construction',
    recommendedServices: ['Website design', 'SEO', 'Brand identity design'],
  },
  {
    id: 'cat-hardware-stores',
    name: 'Hardware stores',
    group: 'Construction',
    recommendedServices: ['Website design', 'SEO', 'Digital marketing'],
  },
  {
    id: 'cat-electrical-stores',
    name: 'Electrical stores',
    group: 'Construction',
    recommendedServices: ['Website design', 'SEO', 'Brand identity design'],
  },

  // Industrial
  {
    id: 'cat-manufacturers',
    name: 'Manufacturers',
    group: 'Industrial',
    recommendedServices: ['Website design', 'Brand identity design', 'SEO', 'Marketing strategy'],
  },
  {
    id: 'cat-factories',
    name: 'Factories',
    group: 'Industrial',
    recommendedServices: ['Website design', 'Brand identity design', 'Video content creation', 'SEO'],
  },
  {
    id: 'cat-fabrication',
    name: 'Fabrication companies',
    group: 'Industrial',
    recommendedServices: ['Website design', 'SEO', 'Digital marketing'],
  },
  {
    id: 'cat-engineering',
    name: 'Engineering companies',
    group: 'Industrial',
    recommendedServices: ['Website design', 'Brand identity design', 'Marketing strategy', 'SEO'],
  },
  {
    id: 'cat-industrial-suppliers',
    name: 'Industrial suppliers',
    group: 'Industrial',
    recommendedServices: ['Website design', 'SEO', 'Digital marketing'],
  },
  {
    id: 'cat-packaging',
    name: 'Packaging companies',
    group: 'Industrial',
    recommendedServices: ['Website design', 'Brand identity design', 'SEO'],
  },
  {
    id: 'cat-logistics',
    name: 'Logistics companies',
    group: 'Industrial',
    recommendedServices: ['Website design', 'SEO', 'Digital marketing'],
  },

  // Automotive
  {
    id: 'cat-car-dealers',
    name: 'Car dealers',
    group: 'Automotive',
    recommendedServices: ['Digital marketing', 'Video content creation', 'Advertising creatives', 'Website design'],
  },
  {
    id: 'cat-car-service',
    name: 'Car service centres',
    group: 'Automotive',
    recommendedServices: ['Website design', 'SEO', 'Social media marketing', 'Advertising creatives'],
  },
  {
    id: 'cat-bike-service',
    name: 'Bike service centres',
    group: 'Automotive',
    recommendedServices: ['Website design', 'SEO', 'Social media content creation'],
  },
  {
    id: 'cat-car-detailing',
    name: 'Car detailing centres',
    group: 'Automotive',
    recommendedServices: ['Video editing', 'Social media content creation', 'Advertising creatives', 'Website design'],
  },
  {
    id: 'cat-driving-schools',
    name: 'Driving schools',
    group: 'Automotive',
    recommendedServices: ['Website design', 'SEO', 'Digital marketing'],
  },

  // Education
  {
    id: 'cat-schools',
    name: 'Schools',
    group: 'Education',
    recommendedServices: ['Website design', 'Video content creation', 'Social media management', 'SEO'],
  },
  {
    id: 'cat-preschools',
    name: 'Preschools',
    group: 'Education',
    recommendedServices: ['Website design', 'Social media marketing', 'Advertising creatives', 'Graphic design'],
  },
  {
    id: 'cat-tuition',
    name: 'Tuition centres',
    group: 'Education',
    recommendedServices: ['Digital marketing', 'Advertising creatives', 'Website design', 'SEO'],
  },
  {
    id: 'cat-coaching',
    name: 'Coaching institutes',
    group: 'Education',
    recommendedServices: ['Website design', 'Digital marketing', 'Video content creation', 'SEO'],
  },
  {
    id: 'cat-training',
    name: 'Training institutes',
    group: 'Education',
    recommendedServices: ['Website design', 'Digital marketing', 'Marketing strategy', 'SEO'],
  },

  // Retail
  {
    id: 'cat-clothing',
    name: 'Clothing brands',
    group: 'Retail',
    recommendedServices: ['Social media marketing', 'Advertising creatives', 'Website design', 'Video content creation'],
  },
  {
    id: 'cat-product-brands',
    name: 'Product brands',
    group: 'Retail',
    recommendedServices: ['Website design', 'Digital marketing', 'Brand identity design', 'SEO', 'Advertising creatives'],
  },
  {
    id: 'cat-boutiques',
    name: 'Boutiques',
    group: 'Retail',
    recommendedServices: ['Brand identity design', 'Social media content creation', 'Website design', 'Video editing'],
  },
  {
    id: 'cat-jewellery',
    name: 'Jewellery stores',
    group: 'Retail',
    recommendedServices: ['Video content creation', 'Brand identity design', 'Advertising creatives', 'Website design'],
  },
  {
    id: 'cat-supermarkets',
    name: 'Supermarkets',
    group: 'Retail',
    recommendedServices: ['Graphic design', 'Social media marketing', 'Digital marketing'],
  },
  {
    id: 'cat-electronics',
    name: 'Electronics stores',
    group: 'Retail',
    recommendedServices: ['Website design', 'SEO', 'Advertising creatives', 'Digital marketing'],
  },
  {
    id: 'cat-local-retail',
    name: 'Local retail businesses',
    group: 'Retail',
    recommendedServices: ['Logo design', 'Graphic design', 'Digital marketing'],
  },

  // Services
  {
    id: 'cat-photography',
    name: 'Photography studios',
    group: 'Services',
    recommendedServices: ['Website design', 'Brand identity design', 'SEO', 'Social media marketing'],
  },
  {
    id: 'cat-event-management',
    name: 'Event management companies',
    group: 'Services',
    recommendedServices: ['Website design', 'Video editing', 'Social media marketing', 'Advertising creatives'],
  },
  {
    id: 'cat-wedding-planners',
    name: 'Wedding planners',
    group: 'Services',
    recommendedServices: ['Website design', 'Brand identity design', 'Video content creation', 'Social media marketing'],
  },
  {
    id: 'cat-travel-agencies',
    name: 'Travel agencies',
    group: 'Services',
    recommendedServices: ['Website design', 'SEO', 'Advertising creatives', 'Social media marketing'],
  },
  {
    id: 'cat-professional-services',
    name: 'Professional service providers',
    group: 'Services',
    recommendedServices: ['Website design', 'Brand identity design', 'Marketing strategy', 'SEO'],
  },
];
