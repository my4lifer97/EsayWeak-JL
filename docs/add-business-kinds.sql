-- More kinds of business to choose from at sign-up and to filter by in the app and on the website.
-- Only adds rows; safe to run twice. A kind can be hidden again with "IsActive" = false.
INSERT INTO "BusinessTypeDefinitions" ("Id", "Key", "DisplayNameEn", "DisplayNameAr", "DisplayNameHe", "IsActive") VALUES
  ('00000000000000000000000000000005', 'clinic',       'Clinic',              'عيادة',            'מרפאה',            true),
  ('00000000000000000000000000000006', 'dentist',      'Dentist',             'طبيب أسنان',       'רופא שיניים',      true),
  ('00000000000000000000000000000007', 'spa-massage',  'Spa & Massage',       'سبا ومساج',        'ספא ועיסוי',       true),
  ('00000000000000000000000000000008', 'fitness',      'Fitness & Training',  'لياقة وتدريب',     'כושר ואימונים',    true),
  ('00000000000000000000000000000009', 'lessons',      'Lessons & Tutoring',  'دروس وتعليم',      'שיעורים והוראה',   true),
  ('0000000000000000000000000000000a', 'pet-care',     'Pet Care',            'رعاية الحيوانات',  'טיפול בחיות מחמד', true),
  ('0000000000000000000000000000000b', 'car-service',  'Car Service',         'خدمات سيارات',     'שירותי רכב',       true),
  ('0000000000000000000000000000000c', 'home-repair',  'Home & Repairs',      'منزل وتصليحات',    'בית ותיקונים',     true),
  ('0000000000000000000000000000000d', 'photography',  'Photography',         'تصوير',            'צילום',            true),
  ('0000000000000000000000000000000e', 'consulting',   'Advice & Consulting', 'استشارات',         'ייעוץ',            true)
ON CONFLICT DO NOTHING;
