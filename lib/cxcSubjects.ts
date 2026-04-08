export interface CxcSubjectDefinition {
  id: string;
  label: string;
  icon: string;
  topics: string[];
}

export const CXC_SUBJECTS: CxcSubjectDefinition[] = [
  { id: 'cxc-biology', label: 'Biology', icon: '🧬', topics: ['Cell Structure', 'Photosynthesis', 'Respiration', 'Genetics', 'Ecology', 'Nutrition', 'Reproduction', 'Homeostasis'] },
  { id: 'cxc-chemistry', label: 'Chemistry', icon: '⚗️', topics: ['Atoms', 'Periodic Table', 'Chemical Bonding', 'Acids and Bases', 'Organic Chemistry', 'Electrolysis', 'Rates of Reaction', 'Stoichiometry'] },
  { id: 'cxc-physics', label: 'Physics', icon: '⚡', topics: ['Motion', 'Forces', 'Energy', 'Light', 'Sound', 'Electricity', 'Waves', 'Pressure'] },
  { id: 'cxc-mathematics', label: 'Mathematics', icon: '📐', topics: ['Algebra', 'Geometry', 'Trigonometry', 'Statistics', 'Probability', 'Functions', 'Matrices', 'Vectors'] },
  { id: 'cxc-english-a', label: 'English A', icon: '📝', topics: ['Grammar', 'Comprehension', 'Summary Writing', 'Essay Writing', 'Letter Writing', 'Argumentative Writing', 'Vocabulary', 'Punctuation'] },
  { id: 'cxc-english-b', label: 'English B', icon: '📚', topics: ['Poetry Analysis', 'Drama Analysis', 'Prose Analysis', 'Characterization', 'Theme', 'Plot', 'Setting', 'Literary Devices'] },
  { id: 'cxc-history', label: 'History', icon: '🏛️', topics: ['Emancipation', 'Colonialism', 'Revolution', 'World War One', 'World War Two', 'Nationalism', 'Independence', 'Historical Sources'] },
  { id: 'cxc-geography', label: 'Geography', icon: '🌍', topics: ['Weather', 'Climate', 'Rivers', 'Population', 'Migration', 'Plate Tectonics', 'Agriculture', 'Tourism'] },
  { id: 'cxc-social-studies', label: 'Social Studies', icon: '🤝', topics: ['Family', 'Citizenship', 'Government', 'Human Rights', 'Culture', 'CARICOM', 'Consumer Affairs', 'Sustainable Development'] },
  { id: 'cxc-electrical-technology', label: 'Electrical Technology', icon: '💡', topics: ['Electrical Safety', 'Circuits', 'Current', 'Voltage', 'Resistance', 'Wiring', 'Switches', 'Testing'] },
  { id: 'cxc-agricultural-science', label: 'Agricultural Science', icon: '🌾', topics: ['Soil Fertility', 'Crop Production', 'Plant Nutrition', 'Pest Control', 'Livestock', 'Farm Management', 'Irrigation', 'Agribusiness'] },
  { id: 'cxc-economics', label: 'Economics', icon: '📈', topics: ['Demand', 'Supply', 'Inflation', 'Unemployment', 'Economic Growth', 'Fiscal Policy', 'Trade', 'Market Structures'] },
  { id: 'cxc-principles-of-business', label: 'Principles of Business', icon: '💼', topics: ['Forms of Business', 'Production', 'Marketing', 'Consumer Protection', 'Business Finance', 'Human Resources', 'Global Trade', 'Entrepreneurship'] },
  { id: 'cxc-principles-of-accounts', label: 'Principles of Accounts', icon: '🧾', topics: ['Bookkeeping', 'Ledgers', 'Trial Balance', 'Cash Book', 'Income Statement', 'Balance Sheet', 'Depreciation', 'Bank Reconciliation'] },
  { id: 'cxc-spanish', label: 'Spanish', icon: '🇪🇸', topics: ['Greetings', 'Family Vocabulary', 'School Vocabulary', 'Travel', 'Present Tense', 'Past Tense', 'Reading Comprehension', 'Oral Practice'] },
  { id: 'cxc-french', label: 'French', icon: '🇫🇷', topics: ['Greetings', 'Family Vocabulary', 'Food Vocabulary', 'Present Tense', 'Past Tense', 'Listening Practice', 'Reading Passages', 'Conversation'] },
  { id: 'cxc-food-and-nutrition', label: 'Food and Nutrition', icon: '🍎', topics: ['Nutrients', 'Balanced Diet', 'Meal Planning', 'Food Safety', 'Food Storage', 'Digestion', 'Special Diets', 'Food Preparation'] },
  { id: 'cxc-human-and-social-biology', label: 'Human and Social Biology', icon: '🩺', topics: ['Cells', 'Nutrition', 'Digestion', 'Respiration', 'Reproduction', 'Health and Disease', 'Environment', 'Human Relationships'] },
  { id: 'cxc-information-technology', label: 'Information Technology', icon: '💻', topics: ['Computer Systems', 'Word Processing', 'Spreadsheets', 'Databases', 'Presentations', 'Internet Safety', 'Networking', 'Data Processing'] },
  { id: 'cxc-technical-drawing', label: 'Technical Drawing', icon: '📏', topics: ['Lines and Lettering', 'Geometric Construction', 'Orthographic Projection', 'Isometric Drawing', 'Dimensioning', 'Sectional Views', 'Scale Drawing', 'Working Drawings'] },
  { id: 'cxc-caribbean-history', label: 'Caribbean History', icon: '🌴', topics: ['Indigenous Peoples', 'Slavery', 'Emancipation', 'Indentureship', 'Federation', 'Labour Movements', 'Independence', 'Regional Integration'] },
  { id: 'cxc-integrated-science', label: 'Integrated Science', icon: '🔬', topics: ['Scientific Method', 'Matter', 'Energy', 'Forces', 'Plants', 'Human Body', 'Environment', 'Technology'] },
  { id: 'cxc-office-administration', label: 'Office Administration', icon: '🗂️', topics: ['Office Procedures', 'Communication', 'Record Management', 'Meetings', 'Travel Arrangements', 'Accounts', 'Customer Service', 'Human Resources'] },
  { id: 'cxc-visual-arts', label: 'Visual Arts', icon: '🎨', topics: ['Elements of Art', 'Drawing', 'Painting', 'Sculpture', 'Graphic Design', 'Composition', 'Art History', 'Art Criticism'] },
  { id: 'cxc-music', label: 'Music', icon: '🎵', topics: ['Rhythm', 'Melody', 'Harmony', 'Scales', 'Chords', 'Music History', 'Caribbean Music', 'Performance'] },
  { id: 'cxc-physical-education', label: 'Physical Education', icon: '🏃', topics: ['Fitness', 'Warm Up', 'Nutrition', 'Teamwork', 'Injury Prevention', 'Track and Field', 'Sportsmanship', 'Training Methods'] },
  { id: 'cxc-religious-education', label: 'Religious Education', icon: '✝️', topics: ['Belief Systems', 'Christianity', 'Islam', 'Morality', 'Sacred Texts', 'Prayer', 'Festivals', 'Ethics'] },
  { id: 'cxc-literatures-in-english', label: 'Literatures in English', icon: '📖', topics: ['Poetry', 'Drama', 'Prose Fiction', 'Theme', 'Character', 'Setting', 'Narrative Voice', 'Comparative Analysis'] },
  { id: 'cxc-communication-studies', label: 'Communication Studies', icon: '🗣️', topics: ['Communication Models', 'Language and Identity', 'Persuasive Speaking', 'Interviewing', 'Report Writing', 'Visual Communication', 'Audience Analysis', 'Presentation Skills'] },
  { id: 'cxc-caribbean-studies', label: 'Caribbean Studies', icon: '🌺', topics: ['Caribbean Society', 'Culture', 'Economy', 'Development', 'Identity', 'Governance', 'Environment', 'Regional Integration'] },
  { id: 'cxc-sociology', label: 'Sociology', icon: '👥', topics: ['Culture', 'Socialization', 'Family', 'Education', 'Crime', 'Social Class', 'Gender', 'Social Change'] },
  { id: 'cxc-theatre-arts', label: 'Theatre Arts', icon: '🎭', topics: ['Acting', 'Voice', 'Movement', 'Improvisation', 'Script Analysis', 'Directing', 'Stagecraft', 'Performance'] },
  { id: 'cxc-building-technology', label: 'Building Technology', icon: '🏗️', topics: ['Building Materials', 'Foundations', 'Walls', 'Roof Construction', 'Site Safety', 'Blueprint Reading', 'Concrete Work', 'Estimating'] },
  { id: 'cxc-mechanical-engineering-technology', label: 'Mechanical Engineering Technology', icon: '⚙️', topics: ['Workshop Safety', 'Tools', 'Materials', 'Machining', 'Joining Processes', 'Maintenance', 'Engineering Drawing', 'Measurement'] },
  { id: 'cxc-electronic-document-preparation-and-management', label: 'Electronic Document Preparation and Management', icon: '⌨️', topics: ['Keyboarding', 'Formatting', 'Business Documents', 'Tables', 'Mail Merge', 'Document Management', 'Proofreading', 'Office Software'] },
  { id: 'cxc-clothing-and-textiles', label: 'Clothing and Textiles', icon: '🧵', topics: ['Fibres', 'Fabrics', 'Sewing Tools', 'Garment Construction', 'Pattern Layout', 'Textile Care', 'Fashion Design', 'Finishing Techniques'] },
  { id: 'cxc-home-economics-management', label: 'Home Economics Management', icon: '🏠', topics: ['Resource Management', 'Family Budgeting', 'Consumer Education', 'Meal Management', 'Household Safety', 'Time Management', 'Child Care', 'Hospitality'] },
  { id: 'cxc-industrial-technology', label: 'Industrial Technology', icon: '🛠️', topics: ['Safety', 'Materials', 'Tools', 'Design Process', 'Fabrication', 'Finishing', 'Maintenance', 'Quality Control'] },
  { id: 'cxc-electrical-and-electronic-technology', label: 'Electrical and Electronic Technology', icon: '🔌', topics: ['Electronic Components', 'Circuit Diagrams', 'Current', 'Voltage', 'Resistance', 'Digital Electronics', 'Testing Equipment', 'Troubleshooting'] },
  { id: 'cxc-tourism', label: 'Tourism', icon: '✈️', topics: ['Tourism Products', 'Hospitality', 'Customer Service', 'Destinations', 'Sustainable Tourism', 'Travel Planning', 'Heritage Tourism', 'Tourism Marketing'] },
];

export function getCxcSubjectById(id: string) {
  return CXC_SUBJECTS.find((subject) => subject.id === id) ?? null;
}

export function isCxcSubjectPackId(id: string) {
  return id.startsWith('cxc-');
}
