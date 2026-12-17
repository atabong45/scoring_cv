// Dictionnaire maison de compétences (graphe minimal).
// Chaque concept a un identifiant interne stable, ses libellés FR et EN, des variantes d'écriture,
// un parent éventuel et des liens « implique partiellement » ou « proche ».
// ESCO et O*NET viendront compléter ce socle par import (voir scripts/import-esco.ts) :
// le champ esco recevra alors l'URI du concept ESCO correspondant.

export interface SkillConcept {
  id: string;
  fr: string;
  en: string;
  /** Variantes repliées (minuscules, sans accents) reconnues telles quelles. */
  aliases: string[];
  /** Variantes reconnues seulement si la casse correspond exactement (R, C, Go...). */
  caseSensitive?: string[];
  parent?: string;
  /** Avoir ce concept donne un crédit partiel sur ceux-ci (React implique JavaScript). */
  implies?: string[];
  /** Concepts voisins, crédit partiel dans les deux sens (PostgreSQL proche de MySQL). */
  related?: string[];
  category: string;
  /** Certification ou permis : candidat naturel à un critère éliminatoire. */
  credential?: boolean;
  esco?: string;
}

type Opts = Partial<Omit<SkillConcept, "id" | "fr" | "en" | "aliases">>;

const list: SkillConcept[] = [];
function s(id: string, fr: string, en: string, aliases: string[], category: string, opts: Opts = {}): void {
  list.push({ id, fr, en, aliases, category, ...opts });
}

// Langages de programmation
s("programmation", "Programmation informatique", "Computer programming", ["programmation", "developpement logiciel", "software development", "coding", "developpement informatique"], "lang");
s("python", "Python", "Python", ["python", "python3", "python 3"], "lang", { parent: "programmation" });
s("java", "Java", "Java", ["java", "java se", "java ee", "jakarta ee", "j2ee"], "lang", { parent: "programmation" });
s("javascript", "JavaScript", "JavaScript", ["javascript", "js", "ecmascript", "es6"], "lang", { parent: "programmation" });
s("typescript", "TypeScript", "TypeScript", ["typescript"], "lang", { caseSensitive: ["TS"], parent: "programmation", implies: ["javascript"] });
s("csharp", "C#", "C#", ["c#", "csharp", "c sharp"], "lang", { parent: "programmation", related: ["dotnet"] });
s("cpp", "C++", "C++", ["c++", "cpp"], "lang", { parent: "programmation", related: ["c"] });
s("c", "Langage C", "C language", ["langage c", "c language", "ansi c"], "lang", { parent: "programmation", caseSensitive: ["C"] });
s("php", "PHP", "PHP", ["php", "php 8", "php8"], "lang", { parent: "programmation" });
s("go", "Go", "Go", ["golang"], "lang", { parent: "programmation", caseSensitive: ["Go"] });
s("rust", "Rust", "Rust", ["rust"], "lang", { parent: "programmation" });
s("kotlin", "Kotlin", "Kotlin", ["kotlin"], "lang", { parent: "programmation", related: ["java"] });
s("swift", "Swift", "Swift", ["swift"], "lang", { parent: "programmation" });
s("dart", "Dart", "Dart", ["dart"], "lang", { parent: "programmation" });
s("ruby", "Ruby", "Ruby", ["ruby"], "lang", { parent: "programmation" });
s("scala", "Scala", "Scala", ["scala"], "lang", { parent: "programmation", related: ["java"] });
s("r", "Langage R", "R language", ["langage r", "r language", "rstudio", "r studio"], "lang", { parent: "programmation", caseSensitive: ["R"] });
s("matlab", "MATLAB", "MATLAB", ["matlab"], "lang", { parent: "programmation" });
s("sql", "SQL", "SQL", ["sql", "t-sql", "tsql", "pl/sql", "plsql", "requetes sql", "langage sql"], "db");
s("bash", "Bash et scripts shell", "Bash / shell scripting", ["bash", "scripts shell", "shell scripting", "scripting shell"], "lang", { parent: "programmation", related: ["linux"] });
s("powershell", "PowerShell", "PowerShell", ["powershell"], "lang", { parent: "programmation", related: ["windows_server"] });
s("vba", "VBA", "VBA", ["vba", "macros excel", "macros vba"], "lang", { parent: "programmation", implies: ["excel"] });
s("cobol", "COBOL", "COBOL", ["cobol"], "lang", { parent: "programmation" });

// Web front-end
s("html", "HTML", "HTML", ["html", "html5"], "web");
s("css", "CSS", "CSS", ["css", "css3", "sass", "scss"], "web");
s("react", "React", "React", ["react", "reactjs", "react.js"], "web", { implies: ["javascript"], related: ["vue", "angular", "solidjs"] });
s("nextjs", "Next.js", "Next.js", ["next.js", "nextjs", "next js"], "web", { implies: ["react", "javascript"] });
s("vue", "Vue.js", "Vue.js", ["vue", "vue.js", "vuejs", "nuxt", "nuxt.js"], "web", { implies: ["javascript"], related: ["react", "angular"] });
s("angular", "Angular", "Angular", ["angular", "angularjs", "angular.js"], "web", { implies: ["typescript"], related: ["react", "vue"] });
s("solidjs", "SolidJS", "SolidJS", ["solidjs", "solid.js", "solid js"], "web", { implies: ["javascript"], related: ["react"] });
s("svelte", "Svelte", "Svelte", ["svelte", "sveltekit"], "web", { implies: ["javascript"], related: ["react", "vue"] });
s("tailwind", "Tailwind CSS", "Tailwind CSS", ["tailwind", "tailwindcss", "tailwind css"], "web", { implies: ["css"] });
s("bootstrap", "Bootstrap", "Bootstrap", ["bootstrap"], "web", { implies: ["css"] });
s("jquery", "jQuery", "jQuery", ["jquery"], "web", { implies: ["javascript"] });
s("wordpress", "WordPress", "WordPress", ["wordpress"], "web", { implies: ["php"] });
s("figma", "Figma", "Figma", ["figma"], "design", { related: ["ux_design"] });
s("ux_design", "Conception UX/UI", "UX/UI design", ["ux/ui", "ui/ux", "ux design", "ui design", "design d'interface", "experience utilisateur"], "design", { caseSensitive: ["UX", "UI"] });

// Back-end
s("nodejs", "Node.js", "Node.js", ["node.js", "nodejs", "node js", "node"], "backend", { implies: ["javascript"] });
s("express", "Express.js", "Express.js", ["express", "express.js", "expressjs"], "backend", { implies: ["nodejs"], related: ["fastify", "nestjs"] });
s("nestjs", "NestJS", "NestJS", ["nestjs", "nest.js"], "backend", { implies: ["nodejs", "typescript"], related: ["express"] });
s("fastify", "Fastify", "Fastify", ["fastify"], "backend", { implies: ["nodejs"], related: ["express"] });
s("spring", "Spring Boot", "Spring Boot", ["spring boot", "springboot", "spring framework", "spring mvc"], "backend", { caseSensitive: ["Spring"], implies: ["java"] });
s("hibernate", "Hibernate / JPA", "Hibernate / JPA", ["hibernate", "jpa"], "backend", { implies: ["java"] });
s("django", "Django", "Django", ["django", "django rest framework", "drf"], "backend", { implies: ["python"], related: ["flask", "fastapi"] });
s("flask", "Flask", "Flask", ["flask"], "backend", { implies: ["python"], related: ["django", "fastapi"] });
s("fastapi", "FastAPI", "FastAPI", ["fastapi"], "backend", { implies: ["python"], related: ["flask", "django"] });
s("laravel", "Laravel", "Laravel", ["laravel"], "backend", { implies: ["php"], related: ["symfony"] });
s("symfony", "Symfony", "Symfony", ["symfony"], "backend", { implies: ["php"], related: ["laravel"] });
s("dotnet", ".NET", ".NET", [".net", "dotnet", "asp.net", "asp.net core", ".net core", "entity framework"], "backend", { implies: ["csharp"] });
s("rails", "Ruby on Rails", "Ruby on Rails", ["ruby on rails", "ror"], "backend", { implies: ["ruby"] });
s("api_rest", "Conception d'API REST", "REST API design", ["api rest", "rest api", "restful", "apis rest", "rest apis", "api restful", "web services rest"], "backend", { related: ["graphql", "grpc"] });
s("graphql", "GraphQL", "GraphQL", ["graphql"], "backend", { related: ["api_rest"] });
s("grpc", "gRPC", "gRPC", ["grpc"], "backend", { related: ["api_rest"] });
s("microservices", "Architecture microservices", "Microservices architecture", ["microservices", "micro-services", "architecture microservices", "microservice"], "backend", { related: ["docker", "kubernetes"] });
s("clean_architecture", "Architecture hexagonale / Clean / DDD", "Hexagonal / Clean architecture, DDD", ["architecture hexagonale", "hexagonal architecture", "clean architecture", "ddd", "domain driven design", "cqrs"], "backend");
s("kafka", "Apache Kafka", "Apache Kafka", ["kafka", "apache kafka"], "backend", { related: ["rabbitmq"] });
s("rabbitmq", "RabbitMQ", "RabbitMQ", ["rabbitmq"], "backend", { related: ["kafka"] });

// Bases de données
s("bases_de_donnees", "Bases de données", "Databases", ["bases de donnees", "base de donnees", "databases", "sgbd", "sgbdr", "rdbms"], "db");
s("postgresql", "PostgreSQL", "PostgreSQL", ["postgresql", "postgres", "psql"], "db", { parent: "bases_de_donnees", implies: ["sql"], related: ["mysql", "oracle_db", "sql_server"] });
s("mysql", "MySQL", "MySQL", ["mysql", "mariadb"], "db", { parent: "bases_de_donnees", implies: ["sql"], related: ["postgresql", "sql_server"] });
s("oracle_db", "Oracle Database", "Oracle Database", ["oracle database", "oracle db", "base oracle", "oracle 19c", "oracle 12c"], "db", { parent: "bases_de_donnees", implies: ["sql"], related: ["postgresql"] });
s("sql_server", "SQL Server", "SQL Server", ["sql server", "mssql", "ms sql", "microsoft sql server"], "db", { parent: "bases_de_donnees", implies: ["sql"], related: ["postgresql", "mysql"] });
s("mongodb", "MongoDB", "MongoDB", ["mongodb", "mongo"], "db", { parent: "bases_de_donnees", related: ["nosql"] });
s("nosql", "Bases NoSQL", "NoSQL databases", ["nosql", "no-sql"], "db", { parent: "bases_de_donnees" });
s("redis", "Redis", "Redis", ["redis", "valkey"], "db", { parent: "bases_de_donnees", related: ["nosql"] });
s("elasticsearch", "Elasticsearch", "Elasticsearch", ["elasticsearch", "elastic search", "opensearch", "elk"], "db", { parent: "bases_de_donnees" });

// Données et IA
s("data_analysis", "Analyse de données", "Data analysis", ["analyse de donnees", "data analysis", "analyse des donnees", "analyse statistique", "analytics"], "data");
s("statistics", "Statistiques", "Statistics", ["statistiques", "statistics", "statistique", "econometrie", "probabilites"], "data");
s("machine_learning", "Apprentissage automatique", "Machine learning", ["machine learning", "apprentissage automatique", "apprentissage machine"], "ml", { caseSensitive: ["ML"], implies: ["statistics"] });
s("deep_learning", "Apprentissage profond", "Deep learning", ["deep learning", "apprentissage profond", "reseaux de neurones", "neural networks"], "ml", { parent: "machine_learning" });
s("nlp", "Traitement du langage naturel", "Natural language processing", ["nlp", "traitement du langage naturel", "natural language processing", "tal"], "ml", { parent: "machine_learning" });
s("computer_vision", "Vision par ordinateur", "Computer vision", ["vision par ordinateur", "computer vision", "opencv"], "ml", { parent: "machine_learning" });
s("anomaly_detection", "Détection d'anomalies", "Anomaly detection", ["detection d'anomalies", "anomaly detection", "detection de fraude", "fraud detection", "detection des fraudes"], "ml", { parent: "machine_learning" });
s("pandas", "pandas", "pandas", ["pandas"], "data", { implies: ["python", "data_analysis"] });
s("numpy", "NumPy", "NumPy", ["numpy"], "data", { implies: ["python"] });
s("scikit_learn", "scikit-learn", "scikit-learn", ["scikit-learn", "sklearn", "scikit learn"], "ml", { implies: ["machine_learning", "python"] });
s("tensorflow", "TensorFlow", "TensorFlow", ["tensorflow", "keras"], "ml", { implies: ["deep_learning", "python"], related: ["pytorch"] });
s("pytorch", "PyTorch", "PyTorch", ["pytorch", "torch"], "ml", { implies: ["deep_learning", "python"], related: ["tensorflow"] });
s("xgboost", "XGBoost / LightGBM", "XGBoost / LightGBM", ["xgboost", "lightgbm", "catboost", "gradient boosting"], "ml", { implies: ["machine_learning"] });
s("spark", "Apache Spark", "Apache Spark", ["spark", "apache spark", "pyspark", "databricks"], "data", { related: ["hadoop"] });
s("hadoop", "Hadoop", "Hadoop", ["hadoop", "hdfs", "hive"], "data", { related: ["spark"] });
s("etl", "ETL et intégration de données", "ETL / data integration", ["etl", "elt", "integration de donnees", "data integration", "pipelines de donnees", "data pipelines", "talend", "ssis", "airflow", "apache airflow", "dbt"], "data");
s("data_warehouse", "Entrepôt de données", "Data warehousing", ["data warehouse", "entrepot de donnees", "datawarehouse", "modelisation dimensionnelle", "snowflake", "bigquery"], "data", { related: ["etl"] });
s("power_bi", "Power BI", "Power BI", ["power bi", "powerbi", "dax"], "data", { parent: "business_intelligence", related: ["tableau", "excel"] });
s("tableau", "Tableau", "Tableau", ["tableau software", "tableau desktop"], "data", { parent: "business_intelligence", related: ["power_bi"] });
s("business_intelligence", "Informatique décisionnelle", "Business intelligence", ["business intelligence", "informatique decisionnelle", "reporting", "tableaux de bord", "dashboards", "dashboarding"], "data", { caseSensitive: ["BI"], related: ["data_analysis"] });
s("llm_genai", "IA générative", "Generative AI", ["ia generative", "generative ai", "genai", "llm", "rag", "prompt engineering"], "ml", { parent: "machine_learning", related: ["nlp"] });
s("mlops", "MLOps", "MLOps", ["mlops", "mlflow", "kubeflow"], "ml", { implies: ["machine_learning"], related: ["docker"] });

// DevOps, systèmes, réseaux, cloud
s("linux", "Administration Linux", "Linux administration", ["linux", "ubuntu", "debian", "centos", "red hat", "rhel", "administration linux", "unix"], "sys");
s("windows_server", "Windows Server", "Windows Server", ["windows server", "active directory", "ad ds", "gpo"], "sys");
s("docker", "Docker", "Docker", ["docker", "docker compose", "docker-compose", "conteneurisation", "containerization", "conteneurs"], "devops", { related: ["kubernetes"] });
s("kubernetes", "Kubernetes", "Kubernetes", ["kubernetes", "k8s", "openshift", "helm"], "devops", { implies: ["docker"] });
s("ci_cd", "Intégration et déploiement continus", "CI/CD", ["ci/cd", "ci cd", "integration continue", "continuous integration", "deploiement continu", "continuous deployment", "gitlab ci", "github actions", "jenkins", "azure devops"], "devops");
s("git", "Git", "Git", ["git", "github", "gitlab", "bitbucket", "gestion de versions", "version control"], "devops");
s("terraform", "Terraform / Infrastructure as Code", "Terraform / Infrastructure as Code", ["terraform", "infrastructure as code", "iac", "pulumi", "ansible"], "devops");
s("nginx", "Nginx / serveurs web", "Nginx / web servers", ["nginx", "apache httpd", "reverse proxy", "serveur web"], "sys", { related: ["linux"] });
s("monitoring", "Supervision", "Monitoring", ["supervision", "monitoring", "prometheus", "grafana", "zabbix", "nagios", "observabilite", "observability"], "devops");
s("cloud", "Cloud computing", "Cloud computing", ["cloud", "cloud computing", "informatique en nuage"], "cloud");
s("aws", "Amazon Web Services", "Amazon Web Services", ["aws", "amazon web services", "ec2", "s3", "lambda aws"], "cloud", { parent: "cloud", related: ["azure", "gcp"] });
s("azure", "Microsoft Azure", "Microsoft Azure", ["azure", "microsoft azure"], "cloud", { parent: "cloud", related: ["aws", "gcp"] });
s("gcp", "Google Cloud Platform", "Google Cloud Platform", ["gcp", "google cloud", "google cloud platform"], "cloud", { parent: "cloud", related: ["aws", "azure"] });
s("oci", "Oracle Cloud Infrastructure", "Oracle Cloud Infrastructure", ["oci", "oracle cloud", "oracle cloud infrastructure"], "cloud", { parent: "cloud" });
s("virtualization", "Virtualisation", "Virtualization", ["virtualisation", "virtualization", "vmware", "proxmox", "hyper-v", "kvm"], "sys");
s("networking", "Réseaux informatiques", "Computer networking", ["reseaux", "reseau informatique", "networking", "tcp/ip", "vlan", "routage", "routing", "switching", "cisco"], "sys", { caseSensitive: ["LAN", "WAN"] });
s("cybersecurity", "Cybersécurité", "Cybersecurity", ["cybersecurite", "cybersecurity", "securite informatique", "securite des systemes d'information", "ssi", "information security"], "security");
s("devsecops", "DevSecOps", "DevSecOps", ["devsecops"], "security", { implies: ["ci_cd", "cybersecurity"] });
s("pentest", "Tests d'intrusion", "Penetration testing", ["pentest", "tests d'intrusion", "penetration testing", "test d'intrusion", "ethical hacking"], "security", { parent: "cybersecurity" });
s("siem", "SIEM / SOC", "SIEM / SOC", ["siem", "splunk", "qradar", "wazuh"], "security", { caseSensitive: ["SOC"], parent: "cybersecurity" });
s("iam", "Gestion des identités et des accès", "Identity and access management", ["iam", "gestion des identites", "identity and access management", "keycloak", "oauth", "oauth2", "openid connect", "oidc", "sso"], "security", { parent: "cybersecurity" });
s("iso27001", "ISO 27001", "ISO 27001", ["iso 27001", "iso27001", "iso/iec 27001"], "security", { parent: "cybersecurity", credential: true });

// Mobile
s("android", "Développement Android", "Android development", ["android", "android studio"], "mobile", { related: ["kotlin", "java"] });
s("ios", "Développement iOS", "iOS development", ["ios", "swiftui", "xcode"], "mobile", { related: ["swift"] });
s("flutter", "Flutter", "Flutter", ["flutter"], "mobile", { implies: ["dart"], related: ["react_native"] });
s("react_native", "React Native", "React Native", ["react native", "react-native"], "mobile", { implies: ["react", "javascript"], related: ["flutter"] });

// Méthodes et qualité logicielle
s("agile", "Méthodes agiles", "Agile methods", ["agile", "agilite", "methodes agiles", "methodologie agile", "scrum", "kanban"], "method");
s("testing", "Tests logiciels", "Software testing", ["tests unitaires", "unit testing", "tests automatises", "test automation", "jest", "junit", "pytest", "selenium", "cypress", "tdd", "assurance qualite logicielle"], "method", { caseSensitive: ["QA"] });
s("uml", "UML / modélisation", "UML / modeling", ["uml", "merise", "modelisation", "bpmn"], "method");
s("project_management", "Gestion de projet", "Project management", ["gestion de projet", "gestion de projets", "project management", "chef de projet", "pilotage de projet", "conduite de projet", "ms project"], "management");
s("pmp", "Certification PMP", "PMP certification", ["pmp", "pmi-pmp", "project management professional"], "management", { parent: "project_management", credential: true });
s("prince2", "PRINCE2", "PRINCE2", ["prince2", "prince 2"], "management", { parent: "project_management", credential: true });
s("itil", "ITIL", "ITIL", ["itil", "itil v4", "gestion des services informatiques", "itsm"], "management", { credential: true });
s("erp", "Progiciels de gestion intégrés (ERP)", "ERP systems", ["erp", "progiciel de gestion integre", "pgi", "odoo", "dynamics 365", "microsoft dynamics", "sage x3"], "erp");
s("sap", "SAP", "SAP", ["sap", "sap s/4hana", "s/4hana", "sap fi", "sap co", "sap fi/co", "sap mm", "sap sd", "sap hana"], "erp", { parent: "erp" });

// Bureautique
s("office", "Bureautique (Microsoft Office)", "Microsoft Office", ["bureautique", "microsoft office", "ms office", "suite office", "office 365", "microsoft 365", "pack office"], "office");
s("excel", "Excel", "Excel", ["excel", "ms excel", "microsoft excel", "excel avance", "tableaux croises dynamiques", "pivot tables"], "office", { parent: "office" });
s("word", "Word", "Word", ["ms word", "microsoft word", "traitement de texte"], "office", { parent: "office" });
s("powerpoint", "PowerPoint", "PowerPoint", ["powerpoint", "ms powerpoint"], "office", { parent: "office" });

// Finance, comptabilité, audit
s("accounting", "Comptabilité générale", "Accounting", ["comptabilite", "comptabilite generale", "accounting", "general accounting", "tenue de la comptabilite", "ecritures comptables", "bookkeeping"], "finance");
s("cost_accounting", "Comptabilité analytique", "Cost accounting", ["comptabilite analytique", "cost accounting", "controle des couts", "calcul des couts"], "finance", { parent: "accounting" });
s("ohada", "Normes OHADA / SYSCOHADA", "OHADA / SYSCOHADA standards", ["ohada", "syscohada", "syscohada revise", "acte uniforme ohada"], "finance", { parent: "accounting" });
s("ifrs", "Normes IFRS", "IFRS", ["ifrs", "ias/ifrs", "normes ifrs"], "finance", { parent: "accounting" });
s("taxation", "Fiscalité", "Taxation", ["fiscalite", "taxation", "declarations fiscales", "tax", "tva", "droit fiscal"], "finance");
s("financial_analysis", "Analyse financière", "Financial analysis", ["analyse financiere", "financial analysis", "etats financiers", "financial statements", "modelisation financiere", "financial modeling"], "finance");
s("management_control", "Contrôle de gestion", "Management control", ["controle de gestion", "management control", "budgetisation", "elaboration budgetaire", "budgeting", "forecasting", "reporting financier"], "finance");
s("audit", "Audit", "Audit", ["audit", "audit interne", "internal audit", "audit financier", "commissariat aux comptes", "controle interne", "internal control"], "finance");
s("treasury", "Trésorerie", "Treasury", ["tresorerie", "treasury", "gestion de tresorerie", "cash management"], "finance");
s("banking", "Opérations bancaires", "Banking operations", ["operations bancaires", "banque", "banking", "credit bancaire", "analyse de credit", "credit analysis"], "finance");
s("insurance", "Assurance", "Insurance", ["assurance", "insurance", "actuariat", "souscription", "underwriting", "sinistres", "claims"], "finance");
s("acca", "ACCA", "ACCA", ["acca"], "finance", { credential: true, parent: "accounting" });
s("dec", "Diplôme d'expertise comptable", "Chartered accountant", ["expert-comptable", "expert comptable", "diplome d'expertise comptable", "chartered accountant", "cpa"], "finance", { caseSensitive: ["DEC"], credential: true, parent: "accounting" });

// Ressources humaines
s("hr", "Gestion des ressources humaines", "Human resources management", ["ressources humaines", "gestion des ressources humaines", "grh", "human resources", "hr management", "rh"], "hr");
s("payroll", "Paie", "Payroll", ["paie", "gestion de la paie", "payroll", "bulletins de paie", "cnps"], "hr", { parent: "hr" });
s("recruitment", "Recrutement", "Recruitment", ["recrutement", "recruitment", "talent acquisition", "sourcing de candidats", "entretiens de recrutement"], "hr", { parent: "hr" });
s("labor_law", "Droit du travail", "Labour law", ["droit du travail", "labour law", "labor law", "code du travail", "droit social"], "hr", { parent: "hr" });
s("training_mgmt", "Gestion de la formation", "Training management", ["gestion de la formation", "plan de formation", "ingenierie de formation", "training management"], "hr", { parent: "hr" });

// Commercial, marketing, communication
s("sales", "Vente et négociation commerciale", "Sales and negotiation", ["vente", "ventes", "negociation commerciale", "sales", "prospection", "prospection commerciale", "business development", "developpement commercial", "negociation"], "sales");
s("crm", "Gestion de la relation client (CRM)", "Customer relationship management", ["crm", "salesforce", "hubspot", "relation client", "gestion de la relation client", "customer relationship management"], "sales");
s("customer_service", "Service client", "Customer service", ["service client", "customer service", "accueil client", "support client", "customer support", "centre d'appels", "call center"], "sales");
s("marketing", "Marketing", "Marketing", ["marketing", "marketing operationnel", "marketing strategique", "etude de marche", "market research"], "marketing");
s("digital_marketing", "Marketing digital", "Digital marketing", ["marketing digital", "digital marketing", "marketing numerique", "google ads", "facebook ads", "social ads", "emailing"], "marketing", { parent: "marketing" });
s("seo", "Référencement (SEO)", "Search engine optimisation", ["seo", "referencement naturel", "referencement", "search engine optimization"], "marketing", { caseSensitive: ["SEA"], parent: "digital_marketing" });
s("social_media", "Gestion des réseaux sociaux", "Social media management", ["reseaux sociaux", "community management", "community manager", "social media", "gestion des reseaux sociaux"], "marketing", { parent: "digital_marketing" });
s("communication", "Communication", "Communication", ["communication", "communication institutionnelle", "relations publiques", "public relations", "communication d'entreprise"], "marketing");
s("graphic_design", "Conception graphique", "Graphic design", ["infographie", "graphic design", "design graphique", "photoshop", "illustrator", "indesign", "adobe creative suite", "canva"], "design");
s("video_editing", "Montage vidéo", "Video editing", ["montage video", "video editing", "premiere pro", "after effects", "davinci resolve", "capcut", "final cut"], "design");

// Logistique, achats, industrie
s("logistics", "Logistique", "Logistics", ["logistique", "logistics", "supply chain", "chaine logistique", "gestion des flux"], "logistics");
s("inventory", "Gestion des stocks", "Inventory management", ["gestion des stocks", "inventory management", "gestion d'entrepot", "warehouse management", "inventaire", "magasinage"], "logistics", { parent: "logistics" });
s("procurement", "Achats et approvisionnement", "Procurement", ["achats", "approvisionnement", "procurement", "purchasing", "gestion des fournisseurs", "sourcing fournisseurs", "passation des marches", "marches publics"], "logistics");
s("transit", "Transit et dédouanement", "Customs clearance", ["transit", "dedouanement", "douane", "customs clearance", "import-export", "import export", "incoterms"], "logistics", { parent: "logistics" });
s("quality_mgmt", "Management de la qualité", "Quality management", ["management de la qualite", "quality management", "iso 9001", "demarche qualite", "assurance qualite", "quality assurance"], "industry");
s("hse", "Hygiène, sécurité, environnement", "Health, safety and environment", ["hse", "qhse", "hygiene securite environnement", "securite au travail", "health and safety", "iso 45001", "iso 14001"], "industry");
s("maintenance", "Maintenance industrielle", "Industrial maintenance", ["maintenance industrielle", "gmao", "maintenance preventive", "maintenance corrective"], "industry");
s("autocad", "AutoCAD / DAO", "AutoCAD / CAD", ["autocad", "cao", "cad", "solidworks", "revit", "archicad"], "industry", { caseSensitive: ["DAO"] });
s("electricity", "Électricité", "Electrical engineering", ["electricite", "electrotechnique", "electrical engineering", "courant fort", "courant faible", "habilitation electrique"], "industry");
s("civil_engineering", "Génie civil", "Civil engineering", ["genie civil", "civil engineering", "btp", "batiment", "travaux publics", "conduite de travaux", "metre"], "industry");
s("agronomy", "Agronomie", "Agronomy", ["agronomie", "agronomy", "agriculture", "production agricole", "elevage", "zootechnie"], "industry");

// Santé
s("nursing", "Soins infirmiers", "Nursing care", ["soins infirmiers", "nursing", "infirmier", "infirmiere", "soins aux patients", "patient care"], "health");
s("pharmacy", "Pharmacie", "Pharmacy", ["pharmacie", "pharmacy", "dispensation", "officine"], "health");
s("public_health", "Santé publique", "Public health", ["sante publique", "public health", "epidemiologie", "epidemiology"], "health");

// Juridique, enseignement, administration
s("law", "Droit des affaires", "Business law", ["droit des affaires", "business law", "droit des societes", "corporate law", "redaction de contrats", "contract drafting", "juridique", "conformite", "compliance"], "legal");
s("teaching", "Enseignement", "Teaching", ["enseignement", "teaching", "pedagogie", "formation de formateurs", "formateur", "trainer", "animation de formations"], "education");
s("admin_assist", "Assistanat administratif", "Administrative assistance", ["assistanat", "secretariat", "assistance administrative", "administrative assistance", "gestion administrative", "gestion d'agenda"], "admin");
s("translation", "Traduction", "Translation", ["traduction", "translation", "interpretation", "interpretariat"], "admin");

// Savoir-être (comptent dans l'offre, crédit modéré)
s("leadership", "Leadership et encadrement", "Leadership", ["leadership", "management d'equipe", "encadrement", "management d'equipes", "team management", "team leadership", "encadrement d'equipe", "people management"], "soft");
s("teamwork", "Travail en équipe", "Teamwork", ["travail en equipe", "teamwork", "esprit d'equipe", "team player"], "soft");
s("communication_skills", "Aisance relationnelle et communication", "Communication skills", ["aisance relationnelle", "communication skills", "sens de la communication", "qualites relationnelles", "interpersonal skills", "communication orale", "communication ecrite"], "soft");
s("problem_solving", "Résolution de problèmes", "Problem solving", ["resolution de problemes", "problem solving", "esprit d'analyse", "analytical skills", "esprit analytique", "capacite d'analyse"], "soft");
s("autonomy", "Autonomie et rigueur", "Autonomy and rigour", ["autonomie", "rigueur", "autonomous", "rigoureux", "rigoureuse", "self-motivated", "sens de l'organisation"], "soft");

// Permis et habilitations
s("driving_license", "Permis de conduire", "Driving licence", ["permis b", "permis de conduire", "driving licence", "driving license", "permis c", "permis categorie b"], "credential", { credential: true });

// ---------------------------------------------------------------------------------------------
// Compléments du 17/12/2026 : métiers courants des offres au Cameroun et en Afrique francophone,
// outils précis, certifications. Variantes FR et EN, repliées (minuscules, sans accents).
// Les mots trop courants seuls (« transport », « commerce ») ne sont admis qu'en expression.
// ---------------------------------------------------------------------------------------------

// Informatique : compléments
s("vite", "Vite", "Vite", ["vitejs", "vite.js"], "web", { related: ["react", "vue"] });
s("redux", "Redux", "Redux", ["redux", "redux toolkit", "zustand"], "web", { implies: ["react"] });
s("webpack", "Outils de build front-end", "Front-end build tools", ["webpack", "babel", "esbuild", "rollup"], "web", { related: ["javascript"] });
s("pwa", "Applications web progressives", "Progressive web apps", ["pwa", "progressive web app", "progressive web apps", "service worker", "service workers"], "web");
s("threejs", "Three.js / WebGL", "Three.js / WebGL", ["three.js", "threejs", "webgl", "react three fiber"], "web", { implies: ["javascript"] });
s("drupal", "Drupal / Joomla", "Drupal / Joomla", ["drupal", "joomla"], "web", { related: ["wordpress", "php"] });
s("ecommerce_platforms", "Plateformes e-commerce", "E-commerce platforms", ["shopify", "woocommerce", "prestashop", "magento"], "web", { related: ["ecommerce"] });
s("websocket", "Temps réel (WebSocket)", "Real-time (WebSocket)", ["websocket", "websockets", "socket.io", "server-sent events"], "backend");
s("prisma", "ORM JavaScript", "JavaScript ORM", ["prisma", "typeorm", "sequelize", "drizzle"], "backend", { related: ["nodejs"] });
s("quarkus", "Quarkus / Micronaut", "Quarkus / Micronaut", ["quarkus", "micronaut"], "backend", { implies: ["java"] });
s("gin", "Frameworks Go", "Go frameworks", ["gin gonic", "go fiber", "echo framework"], "backend", { implies: ["go"] });
s("spring_security", "Spring Security", "Spring Security", ["spring security"], "backend", { implies: ["spring"] });
s("soap", "Services web SOAP", "SOAP web services", ["soap", "wsdl", "services web soap"], "backend");
s("api_gateway", "Passerelles d'API", "API gateways", ["api gateway", "passerelle api", "kong", "apigee", "api management"], "backend");
s("activemq", "Files de messages", "Message queues", ["activemq", "amazon sqs", "nats", "zeromq", "bus de messages", "message queue", "message broker"], "backend", { related: ["kafka", "rabbitmq"] });
s("sqlite", "SQLite", "SQLite", ["sqlite"], "db", { parent: "bases_de_donnees" });
s("cassandra", "Cassandra", "Cassandra", ["cassandra", "scylladb"], "db", { parent: "nosql" });
s("neo4j", "Bases orientées graphe", "Graph databases", ["neo4j", "base orientee graphe", "graph database", "cypher"], "db", { parent: "nosql" });
s("firebase", "Firebase / Supabase", "Firebase / Supabase", ["firebase", "firestore", "supabase"], "db");
s("db_admin", "Administration de bases de données", "Database administration", ["administration de bases de donnees", "dba", "database administration", "administrateur de bases de donnees", "optimisation de requetes", "query optimization"], "db", { parent: "bases_de_donnees" });
s("vector_db", "Bases vectorielles", "Vector databases", ["pgvector", "qdrant", "weaviate", "pinecone", "milvus", "faiss", "base vectorielle", "vector database"], "db", { related: ["llm_genai"] });
s("data_engineering", "Ingénierie des données", "Data engineering", ["data engineering", "ingenierie des donnees", "data engineer", "ingenieur data"], "data", { related: ["etl", "spark"] });
s("data_viz", "Visualisation de données", "Data visualisation", ["visualisation de donnees", "data visualization", "data visualisation", "dataviz", "matplotlib", "seaborn", "plotly", "d3.js", "looker studio", "google data studio", "qlik", "qlikview", "qlik sense", "metabase", "superset"], "data", { related: ["business_intelligence"] });
s("spss", "Logiciels statistiques", "Statistical software", ["spss", "stata", "sas enterprise guide", "sas base", "eviews", "sphinx"], "data", { implies: ["statistics"] });
s("survey", "Enquêtes et collecte de données", "Surveys and data collection", ["collecte de donnees", "data collection", "kobotoolbox", "kobo toolbox", "odk", "open data kit", "cspro", "enquetes terrain", "enquete de terrain", "field survey", "survey design"], "data", { related: ["statistics"] });
s("gis", "Systèmes d'information géographique", "Geographic information systems", ["systeme d'information geographique", "systemes d'information geographique", "geographic information system", "arcgis", "qgis", "cartographie", "teledetection", "remote sensing"], "data", { caseSensitive: ["SIG", "GIS"] });
s("time_series", "Séries temporelles et prévision", "Time series and forecasting", ["series temporelles", "time series", "prevision de la demande", "demand forecasting", "arima"], "ml", { implies: ["statistics"] });
s("recommender", "Systèmes de recommandation", "Recommender systems", ["systeme de recommandation", "systemes de recommandation", "recommender system", "recommender systems", "recommendation engine"], "ml", { parent: "machine_learning" });
s("hugging_face", "Hugging Face / Transformers", "Hugging Face / Transformers", ["hugging face", "huggingface", "transformers", "sentence-transformers", "spacy", "nltk"], "ml", { implies: ["nlp"] });
s("langchain", "Orchestration de LLM", "LLM orchestration", ["langchain", "llamaindex", "llama index", "langgraph", "agents ia", "ai agents"], "ml", { implies: ["llm_genai"] });
s("explainable_ai", "IA explicable", "Explainable AI", ["ia explicable", "explainable ai", "xai", "shap"], "ml", { parent: "machine_learning" });
s("reinforcement_learning", "Apprentissage par renforcement", "Reinforcement learning", ["apprentissage par renforcement", "reinforcement learning"], "ml", { parent: "machine_learning" });
s("optimization", "Recherche opérationnelle", "Operations research", ["recherche operationnelle", "operations research", "programmation lineaire", "linear programming", "optimisation combinatoire", "methode du simplexe", "simplex method"], "data", { related: ["statistics"] });
s("jupyter", "Notebooks Jupyter", "Jupyter notebooks", ["jupyter", "jupyter notebook", "jupyterlab", "google colab"], "data", { implies: ["python"] });
s("microsoft_fabric", "Microsoft Fabric / Azure Data", "Microsoft Fabric / Azure Data", ["microsoft fabric", "azure data factory", "azure synapse", "synapse analytics", "power query"], "data", { related: ["power_bi", "azure"] });
s("power_platform", "Power Platform", "Power Platform", ["power apps", "powerapps", "power automate", "copilot studio", "power platform"], "office", { related: ["office"] });
s("rpa", "Automatisation robotisée (RPA)", "Robotic process automation", ["rpa", "uipath", "automation anywhere", "blue prism", "automatisation des processus", "process automation", "n8n", "zapier", "make.com"], "devops");
s("sysadmin", "Administration systèmes", "System administration", ["administration systeme", "administration systemes", "administration des systemes", "system administration", "administrateur systeme", "sysadmin"], "sys");
s("helpdesk", "Support informatique", "IT support", ["support informatique", "helpdesk", "help desk", "service desk", "support utilisateurs", "assistance informatique", "it support", "support technique", "technical support", "maintenance informatique", "depannage informatique"], "sys");
s("hardware", "Matériel et parc informatique", "Hardware and IT assets", ["gestion du parc informatique", "parc informatique", "maintenance materielle", "hardware", "montage d'ordinateurs", "it asset management", "glpi"], "sys");
s("messaging", "Messagerie d'entreprise", "Enterprise e-mail", ["zimbra", "exchange server", "microsoft exchange", "postfix", "messagerie d'entreprise", "serveur de messagerie"], "sys");
s("dns_dhcp", "Services réseau (DNS, DHCP)", "Network services (DNS, DHCP)", ["dns", "dhcp", "ldap", "openldap"], "sys", { related: ["networking"] });
s("firewall", "Pare-feu et VPN", "Firewalls and VPN", ["pare-feu", "firewall", "fortinet", "fortigate", "pfsense", "palo alto", "vpn", "ipsec", "wireguard", "openvpn"], "security", { related: ["networking"] });
s("backup", "Sauvegarde et reprise d'activité", "Backup and disaster recovery", ["plan de continuite d'activite", "sauvegarde", "sauvegardes", "backup", "veeam", "plan de reprise d'activite", "disaster recovery", "haute disponibilite", "high availability"], "sys");
s("cloudflare", "CDN et Cloudflare", "CDN and Cloudflare", ["cloudflare", "cloudflare tunnel", "cdn"], "sys");
s("telecom", "Télécommunications", "Telecommunications", ["telecommunications", "telecoms", "telecom", "reseaux mobiles", "mobile networks", "4g", "lte", "5g", "gsm", "umts", "radio frequence", "rf planning"], "telecom");
s("fiber", "Fibre optique", "Fibre optics", ["fibre optique", "fiber optic", "fiber optics", "ftth", "gpon", "fusion de fibre", "otdr"], "telecom", { parent: "telecom" });
s("voip", "Téléphonie IP", "IP telephony", ["voip", "telephonie ip", "ip telephony", "asterisk", "sip", "ipbx", "toip"], "telecom", { related: ["networking"] });
s("blockchain", "Blockchain", "Blockchain", ["blockchain", "smart contracts", "solidity", "web3", "ethereum"], "backend");
s("game_dev", "Développement de jeux vidéo", "Game development", ["developpement de jeux", "game development", "unity", "unreal engine", "godot"], "lang");
s("embedded", "Systèmes embarqués", "Embedded systems", ["systemes embarques", "systeme embarque", "embedded systems", "arduino", "raspberry pi", "microcontroleur", "microcontroller", "stm32", "iot", "internet des objets", "internet of things"], "industry");
s("pen_cert", "Certification sécurité offensive", "Offensive security certification", ["ceh", "certified ethical hacker", "oscp", "comptia pentest+"], "security", { credential: true, implies: ["pentest"] });
s("cissp", "CISSP / CISM / CISA", "CISSP / CISM / CISA", ["cissp", "cism", "cisa"], "security", { credential: true, implies: ["cybersecurity"] });
s("security_plus", "CompTIA Security+", "CompTIA Security+", ["comptia security+", "security+", "comptia security plus"], "security", { credential: true, implies: ["cybersecurity"] });
s("ccna", "Certification Cisco (CCNA, CCNP)", "Cisco certification (CCNA, CCNP)", ["ccna", "ccnp", "ccie"], "sys", { credential: true, implies: ["networking"] });
s("aws_cert", "Certification AWS", "AWS certification", ["aws certified", "aws solutions architect", "aws cloud practitioner", "certification aws", "aws certified solutions architect"], "cloud", { credential: true, implies: ["aws"] });
s("azure_cert", "Certification Microsoft Azure", "Microsoft Azure certification", ["az-900", "az-104", "az-204", "az-305", "dp-900", "ai-900", "azure fundamentals", "azure administrator"], "cloud", { credential: true, implies: ["azure"] });
s("gcp_cert", "Certification Google Cloud", "Google Cloud certification", ["google cloud certified", "professional cloud architect", "associate cloud engineer"], "cloud", { credential: true, implies: ["gcp"] });
s("oci_cert", "Certification Oracle Cloud", "Oracle Cloud certification", ["oci foundations", "oci generative ai professional", "oracle cloud infrastructure certified", "oci ai foundations"], "cloud", { credential: true, implies: ["oci"] });
s("k8s_cert", "Certification Kubernetes", "Kubernetes certification", ["cka", "ckad", "cks", "certified kubernetes administrator"], "devops", { credential: true, implies: ["kubernetes"] });
s("lpi", "Certification Linux", "Linux certification", ["lpic", "lpic-1", "rhcsa", "rhce", "linux+"], "sys", { credential: true, implies: ["linux"] });
s("scrum_cert", "Certification Scrum", "Scrum certification", ["psm i", "psm 1", "csm", "certified scrummaster", "professional scrum master", "safe agilist"], "method", { credential: true, implies: ["agile"] });
s("rgpd", "Protection des données personnelles", "Data protection", ["rgpd", "gdpr", "protection des donnees personnelles", "data protection", "donnees a caractere personnel"], "legal");
s("code_review", "Revue de code et bonnes pratiques", "Code review and good practice", ["revue de code", "code review", "clean code", "design patterns", "patrons de conception", "refactoring", "sonarqube"], "method");
s("devops", "Démarche DevOps", "DevOps", ["devops", "culture devops", "sre", "site reliability engineering"], "devops", { related: ["ci_cd", "docker"] });
s("serverless", "Serverless", "Serverless", ["serverless", "cloud functions", "azure functions", "aws lambda", "vercel", "netlify"], "cloud", { parent: "cloud" });
s("ux_research", "Recherche utilisateur", "User research", ["recherche utilisateur", "user research", "tests utilisateurs", "usability testing", "personas", "wireframes", "maquettage", "prototypage", "prototyping", "zoning", "adobe xd"], "design", { related: ["ux_design", "figma"] });
s("three_d", "Modélisation 3D", "3D modelling", ["modelisation 3d", "3d modeling", "3d modelling", "blender", "3ds max", "sketchup", "cinema 4d"], "design");
s("photography", "Photographie", "Photography", ["photographie", "photography", "lightroom", "prise de vue"], "design");
s("motion_design", "Motion design", "Motion design", ["motion design", "animation 2d", "animation 3d", "motion graphics"], "design", { related: ["video_editing"] });

// Finance, banque, assurance : compléments
s("risk_mgmt", "Gestion des risques", "Risk management", ["gestion des risques", "risk management", "cartographie des risques", "risques operationnels", "operational risk", "risque de credit", "credit risk", "bale ii", "bale iii", "basel iii"], "finance");
s("aml_kyc", "Conformité LBC/FT et KYC", "AML/CFT and KYC compliance", ["lbc/ft", "lutte contre le blanchiment", "anti-money laundering", "aml", "kyc", "know your customer", "connaissance client", "conformite bancaire", "cobac", "gafi", "fatf"], "finance", { related: ["law"] });
s("microfinance", "Microfinance", "Microfinance", ["microfinance", "microcredit", "micro-credit", "emf", "etablissement de microfinance", "mutuelle de credit", "cooperative d'epargne et de credit"], "finance", { related: ["banking"] });
s("mobile_money", "Mobile money et paiements", "Mobile money and payments", ["mobile money", "orange money", "mtn momo", "momo", "paiement mobile", "mobile payment", "monetique", "cartes bancaires", "fintech", "paiements electroniques"], "finance");
s("recovery", "Recouvrement", "Debt collection", ["recouvrement", "recouvrement de creances", "debt collection", "gestion des impayes", "credit management"], "finance");
s("consolidation", "Consolidation des comptes", "Financial consolidation", ["consolidation", "comptes consolides", "consolidated accounts", "consolidation des comptes"], "finance", { implies: ["accounting"] });
s("closing", "Clôtures et états financiers", "Closing and financial statements", ["cloture des comptes", "clotures mensuelles", "month-end closing", "year-end closing", "liasse fiscale", "dsf", "declaration statistique et fiscale", "revision des comptes", "rapprochements bancaires", "bank reconciliation"], "finance", { implies: ["accounting"] });
s("accounting_software", "Logiciels comptables", "Accounting software", ["sage 100", "sage saari", "sage comptabilite", "ciel compta", "quickbooks", "xero", "tompro", "perfecto", "saari"], "finance", { implies: ["accounting"] });
s("public_finance", "Finances publiques", "Public finance", ["finances publiques", "public finance", "comptabilite publique", "public accounting", "execution budgetaire", "loi de finances", "tresor public"], "finance");
s("investment", "Investissement et marchés financiers", "Investment and financial markets", ["analyse d'investissement", "analyse des investissements", "marches financiers", "financial markets", "gestion de portefeuille", "portfolio management", "corporate finance", "finance d'entreprise", "evaluation d'entreprise", "valuation", "fusions-acquisitions", "m&a", "private equity"], "finance");
s("actuarial", "Calcul actuariel", "Actuarial science", ["actuaire", "calcul actuariel", "actuarial", "provisions techniques", "tarification assurance"], "finance", { related: ["insurance", "statistics"] });
s("cfa", "Chartered Financial Analyst, DSCG", "Chartered Financial Analyst, DSCG", ["chartered financial analyst", "dscg", "dcg", "master cca"], "finance", { credential: true, implies: ["financial_analysis"] });

// Ressources humaines : compléments
s("gpec", "GPEC et gestion des compétences", "Workforce and skills planning", ["gpec", "gepp", "gestion previsionnelle des emplois et des competences", "gestion des competences", "workforce planning", "competency management", "referentiel des competences"], "hr", { parent: "hr" });
s("hris", "SIRH", "HR information systems", ["sirh", "hris", "workday", "successfactors", "sage paie", "hr information system"], "hr", { parent: "hr" });
s("performance_mgmt", "Gestion de la performance", "Performance management", ["evaluation annuelle", "entretiens annuels", "entretiens d'evaluation", "performance management", "evaluation des performances", "performance appraisal", "objectifs smart"], "hr", { parent: "hr" });
s("employee_relations", "Relations sociales", "Employee relations", ["relations sociales", "employee relations", "dialogue social", "delegues du personnel", "gestion des conflits", "conflict management"], "hr", { parent: "hr" });
s("hr_admin", "Administration du personnel", "Personnel administration", ["administration du personnel", "gestion administrative du personnel", "personnel administration", "contrats de travail", "dossiers du personnel", "declarations sociales", "gestion des absences"], "hr", { parent: "hr" });
s("compensation", "Rémunération et avantages", "Compensation and benefits", ["gestion des remunerations", "politique de remuneration", "compensation and benefits", "c&b", "politique salariale", "grille salariale", "avantages sociaux"], "hr", { parent: "hr" });
s("onboarding", "Intégration des collaborateurs", "Employee onboarding", ["onboarding", "integration des nouveaux", "parcours d'integration", "accueil des nouveaux collaborateurs"], "hr", { parent: "hr" });
s("coaching", "Coaching et accompagnement", "Coaching", ["coaching", "mentorat", "mentoring", "accompagnement individuel", "developpement personnel"], "hr");

// Commercial, marketing, communication : compléments
s("key_account", "Gestion des grands comptes", "Key account management", ["grands comptes", "key account", "key account management", "kam", "gestion de portefeuille clients", "account management", "fidelisation client", "customer retention"], "sales", { parent: "sales" });
s("retail", "Distribution et commerce de détail", "Retail", ["grande distribution", "retail", "commerce de detail", "merchandising", "trade marketing", "gestion de rayon", "point de vente", "animation commerciale", "vente en magasin"], "sales");
s("b2b_sales", "Vente B2B et appels d'offres", "B2B sales and tenders", ["vente b2b", "b2b sales", "appels d'offres", "reponse aux appels d'offres", "tender", "tenders", "redaction d'offres techniques", "avant-vente", "presales", "pre-sales"], "sales", { parent: "sales" });
s("telesales", "Télévente et téléprospection", "Telesales", ["televente", "teleprospection", "telemarketing", "telesales", "phoning", "prise de rendez-vous"], "sales", { parent: "sales" });
s("ecommerce", "Commerce en ligne", "E-commerce", ["e-commerce", "ecommerce", "commerce en ligne", "vente en ligne", "marketplace", "dropshipping"], "sales");
s("brand", "Marque et stratégie marketing", "Brand and marketing strategy", ["gestion de marque", "brand management", "strategie de marque", "branding", "positionnement", "plan marketing", "marketing mix", "chef de produit", "product marketing"], "marketing", { parent: "marketing" });
s("content", "Création de contenu et rédaction web", "Content creation and copywriting", ["creation de contenu", "content creation", "redaction web", "copywriting", "content marketing", "storytelling", "blogging", "redaction de contenus"], "marketing", { related: ["social_media"] });
s("sea", "Publicité en ligne", "Online advertising", ["meta ads", "tiktok ads", "linkedin ads", "campagnes sponsorisees", "paid media", "ppc"], "marketing", { parent: "digital_marketing" });
s("web_analytics", "Mesure d'audience", "Web analytics", ["google analytics", "ga4", "google tag manager", "web analytics", "mesure d'audience", "matomo"], "marketing", { parent: "digital_marketing" });
s("events", "Événementiel", "Event management", ["evenementiel", "event management", "organisation d'evenements", "organisation de salons", "logistique evenementielle"], "marketing");
s("journalism", "Journalisme et rédaction", "Journalism and writing", ["journalisme", "journalism", "reportage", "presse ecrite", "secretariat de redaction", "relations presse", "press relations", "communique de presse"], "marketing", { related: ["communication"] });
s("market_research_tools", "Études de marché et sondages", "Market research and polling", ["etudes de marche", "etudes quantitatives", "etudes qualitatives", "focus group", "focus groups", "sondage", "sondages"], "marketing", { parent: "marketing" });

// Logistique, achats, industrie, BTP, énergie : compléments
s("transport", "Gestion du transport", "Transport management", ["gestion du transport", "transport management", "transport routier", "transport de marchandises", "freight", "fret", "affretement", "tms", "planification des tournees", "route planning"], "logistics", { parent: "logistics" });
s("fleet", "Gestion de flotte", "Fleet management", ["gestion de flotte", "gestion du parc automobile", "fleet management", "parc automobile", "suivi gps", "geolocalisation de vehicules"], "logistics", { parent: "logistics" });
s("wms", "Logiciels de gestion d'entrepôt", "Warehouse management systems", ["wms", "warehouse management system", "sap ewm", "logiciel de gestion d'entrepot"], "logistics", { implies: ["inventory"] });
s("shipping", "Transport maritime et aérien", "Sea and air freight", ["transport maritime", "shipping", "consignation", "manutention portuaire", "transport aerien", "air freight", "connaissement", "bill of lading", "fret aerien", "fret maritime"], "logistics", { parent: "logistics" });
s("lean", "Lean et amélioration continue", "Lean and continuous improvement", ["lean manufacturing", "lean management", "lean six sigma", "six sigma", "kaizen", "amelioration continue", "continuous improvement", "5s", "smed", "tpm", "value stream mapping"], "industry", { related: ["quality_mgmt"] });
s("production_mgmt", "Gestion de production", "Production management", ["gestion de production", "production management", "planification de la production", "production planning", "ordonnancement", "chef de production", "responsable de production", "conduite de ligne", "mrp"], "industry");
s("mechanics", "Mécanique", "Mechanical engineering", ["mecanique", "genie mecanique", "mechanical engineering", "mecanique automobile", "mecanique engins", "mecanique industrielle", "hydraulique", "pneumatique"], "industry");
s("automation", "Automatisme industriel", "Industrial automation", ["automatisme", "automatismes", "automates programmables", "api siemens", "siemens s7", "tia portal", "scada", "instrumentation", "regulation industrielle"], "industry");
s("welding", "Soudure et chaudronnerie", "Welding and boilermaking", ["soudure", "soudage", "welding", "chaudronnerie", "tuyauterie", "charpente metallique"], "industry");
s("hvac", "Froid et climatisation", "HVAC and refrigeration", ["froid et climatisation", "climatisation", "hvac", "refrigeration", "froid industriel", "genie climatique"], "industry");
s("solar", "Énergie solaire et renouvelable", "Solar and renewable energy", ["energie solaire", "solar energy", "photovoltaique", "photovoltaic", "energies renouvelables", "renewable energy", "dimensionnement solaire", "mini-reseaux", "mini-grids"], "industry", { related: ["electricity"] });
s("power_grid", "Réseaux électriques", "Power grids", ["reseaux electriques", "power distribution", "distribution electrique", "haute tension", "moyenne tension", "basse tension", "postes de transformation", "high voltage"], "industry", { parent: "electricity" });
s("oil_gas", "Pétrole et gaz", "Oil and gas", ["petrole et gaz", "oil and gas", "oil & gas", "hydrocarbures", "upstream", "downstream", "raffinage", "refining", "forage", "drilling"], "industry");
s("mining", "Mines et géologie", "Mining and geology", ["industrie miniere", "exploitation miniere", "mining", "geologie", "geology", "exploration miniere", "geotechnique", "geotechnical"], "industry");
s("surveying", "Topographie", "Land surveying", ["topographie", "topography", "land surveying", "geometre", "station totale", "leve topographique", "gnss", "covadis"], "industry", { related: ["civil_engineering"] });
s("bim", "BIM et dessin bâtiment", "BIM and building design", ["bim", "maquette numerique", "robot structural analysis", "tekla", "etabs", "sap2000", "calcul de structures", "structural analysis", "beton arme", "reinforced concrete"], "industry", { related: ["autocad", "civil_engineering"] });
s("roads", "Routes et ouvrages d'art", "Roads and structures", ["voirie", "ouvrages d'art", "road construction", "assainissement", "hydraulique urbaine", "adduction d'eau", "water supply"], "industry", { parent: "civil_engineering" });
s("site_supervision", "Suivi et contrôle de chantier", "Site supervision", ["suivi de chantier", "controle de chantier", "site supervision", "chef de chantier", "maitrise d'oeuvre", "maitrise d'ouvrage", "dqe", "devis quantitatif"], "industry", { parent: "civil_engineering" });
s("agrifood", "Agroalimentaire", "Food industry", ["agroalimentaire", "agro-alimentaire", "food industry", "food processing", "transformation agroalimentaire", "haccp", "securite alimentaire", "food safety", "iso 22000"], "industry");
s("brewing", "Brasserie et boissons", "Brewing and beverages", ["brasserie", "brewing", "embouteillage", "bottling", "process brassicole", "boissons gazeuses", "soft drinks"], "industry", { related: ["agrifood"] });
s("forestry", "Foresterie et environnement", "Forestry and environment", ["foresterie", "forestry", "gestion forestiere", "environmental management", "etude d'impact environnemental", "eies", "environmental impact assessment", "developpement durable", "sustainability", "rse", "csr"], "industry");
s("livestock", "Élevage et santé animale", "Livestock and animal health", ["aviculture", "pisciculture", "porciculture", "elevage porcin", "elevage de volailles", "sante animale", "veterinaire", "veterinary", "animal husbandry"], "industry", { related: ["agronomy"] });
s("lab", "Analyses de laboratoire", "Laboratory analysis", ["analyses de laboratoire", "laboratory", "laboratory analysis", "controle qualite laboratoire", "chromatographie", "hplc", "microbiologie", "microbiology", "biologie medicale"], "health");

// Santé, social, éducation, hôtellerie : compléments
s("medicine", "Médecine", "Medicine", ["medecine generale", "medecin generaliste", "general practitioner", "consultations medicales", "medical doctor", "medecine interne"], "health");
s("midwifery", "Maïeutique", "Midwifery", ["sage-femme", "sage femme", "midwife", "midwifery", "maieutique", "soins obstetricaux", "accouchements"], "health");
s("nutrition", "Nutrition", "Nutrition", ["nutrition", "dietetique", "dietetics", "nutritionniste", "malnutrition", "securite nutritionnelle"], "health");
s("health_programs", "Programmes de santé", "Health programmes", ["vih/sida", "hiv/aids", "paludisme", "malaria", "tuberculose", "vaccination", "pev", "sante maternelle", "sante communautaire", "community health"], "health", { related: ["public_health"] });
s("social_work", "Action sociale", "Social work", ["travail social", "social work", "assistant social", "assistante sociale", "accompagnement social", "protection de l'enfance", "child protection", "violences basees sur le genre", "vbg", "gbv", "psychosocial"], "social");
s("humanitarian", "Action humanitaire", "Humanitarian action", ["humanitaire", "humanitarian", "aide humanitaire", "urgence humanitaire", "emergency response", "camps de refugies", "refugees", "deplaces internes", "idps", "cash transfer", "transferts monetaires"], "social");
s("monitoring_eval", "Suivi-évaluation", "Monitoring and evaluation", ["suivi-evaluation", "suivi evaluation", "suivi et evaluation", "monitoring and evaluation", "m&e", "cadre logique", "logical framework", "logframe", "theorie du changement", "theory of change", "indicateurs de performance"], "ngo");
s("grant_mgmt", "Gestion de projets de développement", "Development project and grant management", ["gestion de subventions", "grant management", "bailleurs de fonds", "donors", "redaction de propositions", "proposal writing", "note conceptuelle", "concept note", "rapports aux bailleurs", "donor reporting", "projets de developpement", "development projects", "usaid", "union europeenne", "banque mondiale", "world bank"], "ngo", { related: ["project_management"] });
s("capacity_building", "Renforcement des capacités", "Capacity building", ["renforcement des capacites", "capacity building", "sensibilisation", "awareness raising", "animation communautaire", "mobilisation communautaire", "community mobilization"], "ngo");
s("hospitality", "Hôtellerie", "Hospitality", ["hotellerie", "hospitality", "reception hoteliere", "front office", "gestion hoteliere", "hotel management", "revenue management", "housekeeping", "gouvernante"], "hospitality");
s("catering", "Restauration et cuisine", "Catering and cooking", ["restauration collective", "restauration rapide", "catering", "cuisine", "cuisinier", "chef cuisinier", "cook", "patisserie", "pastry", "service en salle", "barman", "food and beverage"], "hospitality");
s("tourism", "Tourisme", "Tourism", ["tourisme", "tourism", "agence de voyage", "travel agency", "billetterie", "ticketing", "amadeus", "galileo", "guide touristique"], "hospitality");
s("early_childhood", "Petite enfance", "Early childhood", ["petite enfance", "early childhood", "educatrice", "educateur", "maternelle", "garde d'enfants", "childcare"], "education", { related: ["teaching"] });
s("e_learning", "Formation à distance", "E-learning", ["e-learning", "elearning", "formation a distance", "formation en ligne", "moodle", "lms", "articulate storyline", "classes virtuelles"], "education", { related: ["teaching"] });
s("research", "Recherche scientifique", "Scientific research", ["recherche scientifique", "scientific research", "publications scientifiques", "revue de litterature", "literature review", "methodologie de recherche", "research methodology", "these de doctorat", "phd research"], "education");

// Juridique, administration, sécurité : compléments
s("labor_law_ohada", "Droit OHADA", "OHADA law", ["droit ohada", "actes uniformes", "ohada law"], "legal", { related: ["law", "ohada"] });
s("litigation", "Contentieux et procédure", "Litigation", ["contentieux", "litigation", "procedure civile", "procedure penale", "plaidoirie", "precontentieux", "arbitrage", "arbitration", "mediation"], "legal");
s("real_estate", "Immobilier et foncier", "Real estate and land", ["immobilier", "real estate", "gestion immobiliere", "property management", "droit foncier", "foncier", "gestion locative", "titres fonciers", "cadastre"], "legal");
s("contract_mgmt", "Gestion des contrats", "Contract management", ["gestion des contrats", "contract management", "suivi des contrats", "negociation des contrats", "contract negotiation"], "legal", { related: ["law", "procurement"] });
s("archiving", "Archivage et gestion documentaire", "Records and document management", ["archivage", "archives", "gestion documentaire", "document management", "records management", "ged", "gestion electronique des documents", "courrier"], "admin");
s("reception", "Accueil et standard", "Front desk and switchboard", ["standard telephonique", "receptionniste", "receptionist", "hotesse d'accueil", "front desk", "accueil physique et telephonique"], "admin");
s("bilingual_secretary", "Secrétariat bilingue", "Bilingual secretarial work", ["secretariat bilingue", "secretaire bilingue", "bilingual secretary", "assistante de direction", "executive assistant", "personal assistant", "assistant de direction"], "admin", { parent: "admin_assist" });
s("data_entry", "Saisie de données", "Data entry", ["saisie de donnees", "data entry", "operateur de saisie", "saisie informatique", "codification", "transcription"], "admin");
s("data_labeling", "Annotation de données pour l'IA", "Data labelling for AI", ["annotation de donnees", "data labeling", "data labelling", "data annotation", "labellisation", "evaluation de modeles d'ia", "ai training", "rlhf"], "data", { related: ["machine_learning"] });
s("security_guard", "Sécurité des biens et des personnes", "Security services", ["agent de securite", "security guard", "gardiennage", "securite incendie", "fire safety", "ssiap", "controle d'acces", "videosurveillance", "cctv"], "industry");
s("driving_heavy", "Conduite d'engins et poids lourds", "Heavy vehicle driving", ["permis poids lourds", "permis ce", "permis d", "permis e", "conduite d'engins", "heavy vehicle", "chauffeur poids lourds", "cariste", "forklift", "caces"], "credential", { credential: true, related: ["driving_license"] });
s("first_aid", "Secourisme", "First aid", ["secourisme", "first aid", "sst", "sauveteur secouriste du travail", "premiers secours", "psc1", "cpr"], "credential", { credential: true });
s("toeic_toefl", "Certification d'anglais", "English certification", ["toeic", "toefl", "ielts", "cambridge english", "linguaskill"], "credential", { credential: true });
s("delf", "Certification de français", "French certification", ["delf", "dalf", "tcf", "tef"], "credential", { credential: true });

// Savoir-être : compléments
s("adaptability", "Adaptabilité", "Adaptability", ["adaptabilite", "adaptability", "capacite d'adaptation", "flexibilite", "flexibility", "polyvalence", "polyvalent", "polyvalente", "versatile"], "soft");
s("stress_mgmt", "Résistance au stress", "Working under pressure", ["resistance au stress", "gestion du stress", "travail sous pression", "work under pressure", "working under pressure", "stress management", "sang-froid"], "soft");
s("creativity", "Créativité", "Creativity", ["creativite", "creativity", "creatif", "creative", "esprit creatif", "force de proposition"], "soft");
s("customer_focus", "Sens du service client", "Customer focus", ["sens du service", "sens du client", "orientation client", "customer focus", "customer-oriented", "service oriented"], "soft");
s("integrity", "Intégrité et discrétion", "Integrity and discretion", ["integrite", "integrity", "honnetete", "honesty", "discretion", "confidentialite", "sens de l'ethique", "probite"], "soft");
s("time_mgmt", "Gestion du temps et des priorités", "Time management", ["gestion du temps", "time management", "gestion des priorites", "sens des priorites", "prioritization", "respect des delais", "meeting deadlines", "ponctualite", "punctuality"], "soft");
s("negotiation_soft", "Diplomatie et persuasion", "Diplomacy and persuasion", ["diplomatie", "diplomacy", "persuasion", "force de conviction", "sens de la negociation", "assertivite", "assertiveness"], "soft");
s("initiative", "Esprit d'initiative", "Initiative", ["esprit d'initiative", "sens de l'initiative", "proactivite", "proactive", "proactif", "self-starter"], "soft");
s("learning_agility", "Curiosité et apprentissage", "Curiosity and learning", ["curiosite", "curiosity", "curieux", "envie d'apprendre", "eager to learn", "apprentissage rapide", "fast learner", "quick learner", "veille technologique"], "soft");
s("public_speaking", "Prise de parole en public", "Public speaking", ["prise de parole en public", "public speaking", "presentation orale", "aisance a l'oral", "art oratoire"], "soft");
s("critical_thinking", "Esprit critique et sens de la décision", "Critical thinking and decision making", ["esprit critique", "critical thinking", "prise de decision", "decision making", "esprit de synthese", "capacite de synthese", "sens du detail", "attention to detail"], "soft");

export const SKILLS: readonly SkillConcept[] = list;
export const SKILL_BY_ID: ReadonlyMap<string, SkillConcept> = new Map(list.map((c) => [c.id, c]));
export const SOFT_CATEGORIES = new Set(["soft"]);
