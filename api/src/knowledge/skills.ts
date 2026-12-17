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

export const SKILLS: readonly SkillConcept[] = list;
export const SKILL_BY_ID: ReadonlyMap<string, SkillConcept> = new Map(list.map((c) => [c.id, c]));
export const SOFT_CATEGORIES = new Set(["soft"]);
