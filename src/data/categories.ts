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
    osmFilters: [
      {key: 'amenity', value: 'dentist'},
      {key: 'healthcare', value: 'dentist'},
    ],
    recommendedServices: ['Website design', 'SEO', 'Social media management', 'Advertising creatives'],
  },
  {
    id: 'cat-hospitals',
    name: 'Hospitals',
    group: 'Healthcare',
    osmFilters: [
      {key: 'amenity', value: 'hospital'},
      {key: 'healthcare', value: 'hospital'},
    ],
    recommendedServices: ['Website design', 'SEO', 'Video content creation', 'Marketing strategy'],
  },
  {
    id: 'cat-general-clinics',
    name: 'General clinics',
    group: 'Healthcare',
    osmFilters: [
      {key: 'amenity', value: 'clinic'},
      {key: 'amenity', value: 'doctors'},
      {key: 'healthcare', value: 'clinic'},
      {key: 'healthcare', value: 'doctor'},
    ],
    recommendedServices: ['Website design', 'SEO', 'Digital marketing', 'Brand identity design'],
  },
  {
    id: 'cat-diagnostic-centres',
    name: 'Diagnostic centres',
    group: 'Healthcare',
    osmFilters: [
      {key: 'healthcare', value: 'laboratory'},
      {key: 'healthcare', value: 'diagnostic'},
      {key: 'healthcare', value: 'sample_collection'},
    ],
    recommendedServices: ['Website design', 'SEO', 'Digital marketing', 'Graphic design'],
  },
  {
    id: 'cat-physiotherapy',
    name: 'Physiotherapy centres',
    group: 'Healthcare',
    osmFilters: [{key: 'healthcare', value: 'physiotherapist'}],
    recommendedServices: ['Website design', 'Social media content creation', 'Video content creation', 'SEO'],
  },
  {
    id: 'cat-veterinary',
    name: 'Veterinary clinics',
    group: 'Healthcare',
    osmFilters: [{key: 'amenity', value: 'veterinary'}],
    recommendedServices: ['Website design', 'Social media management', 'SEO', 'Logo design'],
  },
  {
    id: 'cat-pharmacies',
    name: 'Pharmacies',
    group: 'Healthcare',
    osmFilters: [
      {key: 'amenity', value: 'pharmacy'},
      {key: 'healthcare', value: 'pharmacy'},
    ],
    recommendedServices: ['Digital marketing', 'SEO', 'Brand identity design'],
  },

  // Beauty & Wellness
  {
    id: 'cat-beauty-salons',
    name: 'Beauty salons',
    group: 'Beauty',
    osmFilters: [
      {key: 'shop', value: 'beauty'},
      {key: 'shop', value: 'hairdresser'},
    ],
    recommendedServices: ['Social media marketing', 'Social media content creation', 'Video editing', 'Website design'],
  },
  {
    id: 'cat-spas',
    name: 'Spas',
    group: 'Beauty',
    osmFilters: [
      {key: 'leisure', value: 'spa'},
      {key: 'amenity', value: 'spa'},
      {key: 'shop', value: 'massage'},
    ],
    recommendedServices: ['Website design', 'Brand identity design', 'Advertising creatives', 'Social media management'],
  },
  {
    id: 'cat-bridal-makeup',
    name: 'Bridal makeup artists',
    group: 'Beauty',
    osmFilters: [],
    manualDiscoveryOnly: true,
    recommendedServices: ['Social media content creation', 'Video content creation', 'Website design', 'Brand identity design'],
  },
  {
    id: 'cat-makeup-studios',
    name: 'Makeup studios',
    group: 'Beauty',
    osmFilters: [{key: 'shop', value: 'cosmetics'}],
    recommendedServices: ['Social media marketing', 'Video editing', 'Brand identity design', 'Website design'],
  },
  {
    id: 'cat-gyms',
    name: 'Gyms',
    group: 'Beauty',
    osmFilters: [
      {key: 'leisure', value: 'fitness_centre'},
      {key: 'sport', value: 'fitness'},
    ],
    recommendedServices: ['Video content creation', 'Advertising creatives', 'Social media marketing', 'Website design'],
  },
  {
    id: 'cat-fitness-centres',
    name: 'Fitness centres',
    group: 'Beauty',
    osmFilters: [{key: 'leisure', value: 'sports_centre'}],
    recommendedServices: ['Social media marketing', 'Video editing', 'Website design', 'SEO'],
  },
  {
    id: 'cat-yoga-studios',
    name: 'Yoga studios',
    group: 'Beauty',
    osmFilters: [{key: 'sport', value: 'yoga'}],
    recommendedServices: ['Website design', 'Social media management', 'Video content creation', 'Brand identity design'],
  },

  // Food & Hospitality
  {
    id: 'cat-restaurants',
    name: 'Restaurants',
    group: 'Food',
    osmFilters: [{key: 'amenity', value: 'restaurant'}],
    recommendedServices: ['Social media content creation', 'Video editing', 'Graphic design', 'Website design'],
  },
  {
    id: 'cat-cafes',
    name: 'Cafés',
    group: 'Food',
    osmFilters: [{key: 'amenity', value: 'cafe'}],
    recommendedServices: ['Social media marketing', 'Social media content creation', 'Brand identity design', 'Video content creation'],
  },
  {
    id: 'cat-bakeries',
    name: 'Bakeries',
    group: 'Food',
    osmFilters: [
      {key: 'shop', value: 'bakery'},
      {key: 'shop', value: 'pastry'},
    ],
    recommendedServices: ['Brand identity design', 'Social media content creation', 'Graphic design', 'Website design'],
  },
  {
    id: 'cat-catering',
    name: 'Catering services',
    group: 'Food',
    osmFilters: [{key: 'craft', value: 'caterer'}],
    recommendedServices: ['Website design', 'SEO', 'Graphic design', 'Advertising creatives'],
  },
  {
    id: 'cat-hotels',
    name: 'Hotels',
    group: 'Food',
    osmFilters: [{key: 'tourism', value: 'hotel'}],
    recommendedServices: ['Website design', 'SEO', 'Video content creation', 'Digital marketing'],
  },
  {
    id: 'cat-resorts',
    name: 'Resorts',
    group: 'Food',
    osmFilters: [
      {key: 'leisure', value: 'resort'},
      {key: 'tourism', value: 'resort'},
    ],
    recommendedServices: ['Website design', 'Video content creation', 'Digital marketing', 'Advertising creatives'],
  },

  // Construction & Real Estate
  {
    id: 'cat-interior-designers',
    name: 'Interior designers',
    group: 'Construction',
    osmFilters: [
      {key: 'office', value: 'interior_design'},
      {key: 'shop', value: 'interior_decoration'},
      {key: 'craft', value: 'interior_decorator'},
    ],
    recommendedServices: ['Website design', 'Brand identity design', 'Video content creation', 'Social media marketing'],
  },
  {
    id: 'cat-architects',
    name: 'Architects',
    group: 'Construction',
    osmFilters: [{key: 'office', value: 'architect'}],
    recommendedServices: ['Website design', 'Brand identity design', 'SEO', 'Video content creation'],
  },
  {
    id: 'cat-construction',
    name: 'Construction companies',
    group: 'Construction',
    osmFilters: [
      {key: 'office', value: 'construction_company'},
      {key: 'craft', value: 'builder'},
    ],
    recommendedServices: ['Website design', 'Brand identity design', 'Marketing strategy', 'SEO'],
  },
  {
    id: 'cat-real-estate',
    name: 'Real estate agencies',
    group: 'Construction',
    osmFilters: [{key: 'office', value: 'estate_agent'}],
    recommendedServices: ['Website design', 'Digital marketing', 'Advertising creatives', 'Video content creation'],
  },
  {
    id: 'cat-property-developers',
    name: 'Property developers',
    group: 'Construction',
    osmFilters: [{key: 'office', value: 'property_management'}],
    recommendedServices: ['Website design', 'Advertising creatives', 'Video content creation', 'Marketing strategy'],
  },
  {
    id: 'cat-furniture-stores',
    name: 'Furniture stores',
    group: 'Construction',
    osmFilters: [{key: 'shop', value: 'furniture'}],
    recommendedServices: ['Website design', 'Social media marketing', 'Advertising creatives', 'SEO'],
  },
  {
    id: 'cat-granite-dealers',
    name: 'Granite dealers',
    group: 'Construction',
    osmFilters: [
      {key: 'shop', value: 'tiles'},
      {key: 'craft', value: 'stonemason'},
    ],
    recommendedServices: ['Website design', 'SEO', 'Digital marketing', 'Graphic design'],
  },
  {
    id: 'cat-marble-dealers',
    name: 'Marble dealers',
    group: 'Construction',
    osmFilters: [{key: 'shop', value: 'stone'}],
    recommendedServices: ['Website design', 'SEO', 'Brand identity design'],
  },
  {
    id: 'cat-hardware-stores',
    name: 'Hardware stores',
    group: 'Construction',
    osmFilters: [{key: 'shop', value: 'hardware'}],
    recommendedServices: ['Website design', 'SEO', 'Digital marketing'],
  },
  {
    id: 'cat-electrical-stores',
    name: 'Electrical stores',
    group: 'Construction',
    osmFilters: [{key: 'shop', value: 'electrical'}],
    recommendedServices: ['Website design', 'SEO', 'Brand identity design'],
  },

  // Industrial
  {
    id: 'cat-manufacturers',
    name: 'Manufacturers',
    group: 'Industrial',
    osmFilters: [{key: 'man_made', value: 'works'}],
    recommendedServices: ['Website design', 'Brand identity design', 'SEO', 'Marketing strategy'],
  },
  {
    id: 'cat-factories',
    name: 'Factories',
    group: 'Industrial',
    osmFilters: [{key: 'industrial', value: 'factory'}],
    recommendedServices: ['Website design', 'Brand identity design', 'Video content creation', 'SEO'],
  },
  {
    id: 'cat-fabrication',
    name: 'Fabrication companies',
    group: 'Industrial',
    osmFilters: [{key: 'craft', value: 'metal_construction'}],
    recommendedServices: ['Website design', 'SEO', 'Digital marketing'],
  },
  {
    id: 'cat-engineering',
    name: 'Engineering companies',
    group: 'Industrial',
    osmFilters: [{key: 'office', value: 'engineer'}],
    recommendedServices: ['Website design', 'Brand identity design', 'Marketing strategy', 'SEO'],
  },
  {
    id: 'cat-industrial-suppliers',
    name: 'Industrial suppliers',
    group: 'Industrial',
    osmFilters: [{key: 'shop', value: 'trade'}],
    recommendedServices: ['Website design', 'SEO', 'Digital marketing'],
  },
  {
    id: 'cat-packaging',
    name: 'Packaging companies',
    group: 'Industrial',
    osmFilters: [],
    manualDiscoveryOnly: true,
    recommendedServices: ['Website design', 'Brand identity design', 'SEO'],
  },
  {
    id: 'cat-logistics',
    name: 'Logistics companies',
    group: 'Industrial',
    osmFilters: [
      {key: 'office', value: 'logistics'},
      {key: 'office', value: 'courier'},
    ],
    recommendedServices: ['Website design', 'SEO', 'Digital marketing'],
  },

  // Automotive
  {
    id: 'cat-car-dealers',
    name: 'Car dealers',
    group: 'Automotive',
    osmFilters: [{key: 'shop', value: 'car'}],
    recommendedServices: ['Digital marketing', 'Video content creation', 'Advertising creatives', 'Website design'],
  },
  {
    id: 'cat-car-service',
    name: 'Car service centres',
    group: 'Automotive',
    osmFilters: [{key: 'shop', value: 'car_repair'}],
    recommendedServices: ['Website design', 'SEO', 'Social media marketing', 'Advertising creatives'],
  },
  {
    id: 'cat-bike-service',
    name: 'Bike service centres',
    group: 'Automotive',
    osmFilters: [
      {key: 'shop', value: 'motorcycle_repair'},
      {key: 'shop', value: 'motorcycle'},
    ],
    recommendedServices: ['Website design', 'SEO', 'Social media content creation'],
  },
  {
    id: 'cat-car-detailing',
    name: 'Car detailing centres',
    group: 'Automotive',
    osmFilters: [{key: 'amenity', value: 'car_wash'}],
    recommendedServices: ['Video editing', 'Social media content creation', 'Advertising creatives', 'Website design'],
  },
  {
    id: 'cat-driving-schools',
    name: 'Driving schools',
    group: 'Automotive',
    osmFilters: [{key: 'amenity', value: 'driving_school'}],
    recommendedServices: ['Website design', 'SEO', 'Digital marketing'],
  },

  // Education
  {
    id: 'cat-schools',
    name: 'Schools',
    group: 'Education',
    osmFilters: [{key: 'amenity', value: 'school'}],
    recommendedServices: ['Website design', 'Video content creation', 'Social media management', 'SEO'],
  },
  {
    id: 'cat-preschools',
    name: 'Preschools',
    group: 'Education',
    osmFilters: [{key: 'amenity', value: 'kindergarten'}],
    recommendedServices: ['Website design', 'Social media marketing', 'Advertising creatives', 'Graphic design'],
  },
  {
    id: 'cat-tuition',
    name: 'Tuition centres',
    group: 'Education',
    osmFilters: [{key: 'amenity', value: 'prep_school'}],
    recommendedServices: ['Digital marketing', 'Advertising creatives', 'Website design', 'SEO'],
  },
  {
    id: 'cat-coaching',
    name: 'Coaching institutes',
    group: 'Education',
    osmFilters: [{key: 'office', value: 'educational_institution'}],
    recommendedServices: ['Website design', 'Digital marketing', 'Video content creation', 'SEO'],
  },
  {
    id: 'cat-training',
    name: 'Training institutes',
    group: 'Education',
    osmFilters: [{key: 'amenity', value: 'training'}],
    recommendedServices: ['Website design', 'Digital marketing', 'Marketing strategy', 'SEO'],
  },

  // Retail
  {
    id: 'cat-clothing',
    name: 'Clothing brands',
    group: 'Retail',
    osmFilters: [
      {key: 'shop', value: 'clothes'},
      {key: 'shop', value: 'boutique'},
      {key: 'shop', value: 'fashion'},
    ],
    recommendedServices: ['Social media marketing', 'Advertising creatives', 'Website design', 'Video content creation'],
  },
  {
    id: 'cat-product-brands',
    name: 'Product brands',
    group: 'Retail',
    osmFilters: [
      {key: 'shop', value: 'variety_store'},
      {key: 'shop', value: 'department_store'},
      {key: 'shop', value: 'cosmetics'},
      {key: 'shop', value: 'gift'},
      {key: 'shop', value: 'retail'},
    ],
    recommendedServices: ['Website design', 'Digital marketing', 'Brand identity design', 'SEO', 'Advertising creatives'],
  },
  {
    id: 'cat-boutiques',
    name: 'Boutiques',
    group: 'Retail',
    osmFilters: [{key: 'shop', value: 'boutique'}],
    recommendedServices: ['Brand identity design', 'Social media content creation', 'Website design', 'Video editing'],
  },
  {
    id: 'cat-jewellery',
    name: 'Jewellery stores',
    group: 'Retail',
    osmFilters: [{key: 'shop', value: 'jewelry'}],
    recommendedServices: ['Video content creation', 'Brand identity design', 'Advertising creatives', 'Website design'],
  },
  {
    id: 'cat-supermarkets',
    name: 'Supermarkets',
    group: 'Retail',
    osmFilters: [{key: 'shop', value: 'supermarket'}],
    recommendedServices: ['Graphic design', 'Social media marketing', 'Digital marketing'],
  },
  {
    id: 'cat-electronics',
    name: 'Electronics stores',
    group: 'Retail',
    osmFilters: [
      {key: 'shop', value: 'electronics'},
      {key: 'shop', value: 'mobile_phone'},
    ],
    recommendedServices: ['Website design', 'SEO', 'Advertising creatives', 'Digital marketing'],
  },
  {
    id: 'cat-local-retail',
    name: 'Local retail businesses',
    group: 'Retail',
    osmFilters: [{key: 'shop', value: 'department_store'}],
    recommendedServices: ['Logo design', 'Graphic design', 'Digital marketing'],
  },

  // Services
  {
    id: 'cat-photography',
    name: 'Photography studios',
    group: 'Services',
    osmFilters: [{key: 'craft', value: 'photographer'}],
    recommendedServices: ['Website design', 'Brand identity design', 'SEO', 'Social media marketing'],
  },
  {
    id: 'cat-event-management',
    name: 'Event management companies',
    group: 'Services',
    osmFilters: [{key: 'office', value: 'event_planner'}],
    recommendedServices: ['Website design', 'Video editing', 'Social media marketing', 'Advertising creatives'],
  },
  {
    id: 'cat-wedding-planners',
    name: 'Wedding planners',
    group: 'Services',
    osmFilters: [],
    manualDiscoveryOnly: true,
    recommendedServices: ['Website design', 'Brand identity design', 'Video content creation', 'Social media marketing'],
  },
  {
    id: 'cat-travel-agencies',
    name: 'Travel agencies',
    group: 'Services',
    osmFilters: [
      {key: 'shop', value: 'travel_agency'},
      {key: 'office', value: 'travel_agent'},
    ],
    recommendedServices: ['Website design', 'SEO', 'Advertising creatives', 'Social media marketing'],
  },
  {
    id: 'cat-professional-services',
    name: 'Professional service providers',
    group: 'Services',
    osmFilters: [
      {key: 'office', value: 'accountant'},
      {key: 'office', value: 'lawyer'},
      {key: 'office', value: 'consulting'},
    ],
    recommendedServices: ['Website design', 'Brand identity design', 'Marketing strategy', 'SEO'],
  },
];

export function matchCategoryIdsFromOsmTags(
  tags: Record<string, string>,
  selectedCategories: CategoryDefinition[]
): CategoryDefinition[] {
  const matched: CategoryDefinition[] = [];
  for (const category of selectedCategories) {
    if (category.manualDiscoveryOnly || category.osmFilters.length === 0) continue;
    const isHit = category.osmFilters.some((f) => {
      const val = tags[f.key];
      if (!val) return false;
      if (!f.value) return true;
      if (Array.isArray(f.value)) return f.value.includes(val);
      return val === f.value;
    });
    if (isHit) {
      matched.push(category);
    }
  }
  return matched;
}
