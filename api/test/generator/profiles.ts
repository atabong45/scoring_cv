// Profils de CV et offres fictifs pour tester le score sans données annotées.
// Chaque métier a une offre, un CV « fort », un CV « moyen » et un CV « faible » ; on connaît
// aussi les métiers voisins et éloignés, ce qui donne des paires graduées
// (même métier > métier voisin > métier éloigné).

export interface CvJobSpec {
  title: string;
  employer: string;
  city?: string;
  period: string;
  bullets: string[];
}

export interface CvSpec {
  name: string;
  gender: "f" | "m";
  title: string;
  city: string;
  phone: string;
  email: string;
  birth?: string;
  summary: string;
  jobs: CvJobSpec[];
  education: { degree: string; school: string; year: string }[];
  skills: string[];
  languages: string[];
  interests: string[];
  certifications?: string[];
}

export type Occupation = "backend_java" | "frontend_react" | "data_analyst" | "comptable" | "rh" | "commercial" | "logisticien";
export const OCCUPATIONS: Occupation[] = ["backend_java", "frontend_react", "data_analyst", "comptable", "rh", "commercial", "logisticien"];

export const NEIGHBOR: Record<Occupation, Occupation> = {
  backend_java: "frontend_react",
  frontend_react: "backend_java",
  data_analyst: "backend_java",
  comptable: "rh",
  rh: "comptable",
  commercial: "logisticien",
  logisticien: "commercial",
};

export const FAR: Record<Occupation, Occupation> = {
  backend_java: "comptable",
  frontend_react: "logisticien",
  data_analyst: "rh",
  comptable: "frontend_react",
  rh: "backend_java",
  commercial: "data_analyst",
  logisticien: "backend_java",
};

const id = (name: string, gender: "f" | "m") => ({
  name,
  gender,
  phone: "+237 6 77 12 34 56",
  email: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@exemple.cm`,
  birth: "Né(e) le 12/03/1994 à Bafoussam",
});

export const OFFERS: Record<Occupation, string> = {
  backend_java: `Développeur Back-End Java Senior (H/F)

À propos de nous
Nous sommes une entreprise de services numériques basée à Douala, leader sur le marché bancaire.

Vos missions
- Concevoir et développer des API REST en Java avec Spring Boot.
- Faire évoluer une architecture microservices déployée avec Docker et Kubernetes.
- Écrire des tests automatisés et participer aux revues de code.
- Optimiser les requêtes et le modèle de données PostgreSQL.

Profil recherché
- Bac+5 en informatique ou génie logiciel.
- Au moins 5 ans d'expérience en développement back-end.
- Maîtrise de Java et Spring Boot exigée.
- Solides connaissances en PostgreSQL et SQL.
- Pratique de Git et de l'intégration continue (CI/CD).
- Anglais technique courant (B2 minimum).

Atouts
- Connaissance de Kafka serait un plus.
- Expérience avec Kubernetes appréciée.

Informations
Lieu : Douala, Cameroun
Type de contrat : CDI
Rémunération : 900 000 à 1 300 000 FCFA brut par mois
Date limite de candidature : 15/01/2027
Pour postuler, envoyez votre CV à recrutement@exemple.cm`,

  frontend_react: `Développeur Front-End React (H/F)

Le poste
Vous rejoignez l'équipe produit pour construire les interfaces de nos applications web.
- Développer des interfaces en React et TypeScript.
- Intégrer les maquettes Figma en HTML et CSS responsive.
- Consommer des API REST et GraphQL.

Profil recherché
- Bac+3 minimum en informatique.
- 3 ans d'expérience minimum en développement front-end.
- Maîtrise de React, JavaScript et TypeScript indispensable.
- Bonne connaissance de HTML, CSS et Tailwind CSS.
- Français courant, anglais intermédiaire.

Les plus
- Next.js est un plus.
- Tests avec Jest appréciés.

Lieu : Yaoundé, Cameroun - télétravail partiel possible (hybride)
Contrat : CDI`,

  data_analyst: `Data Analyst (H/F)

Missions
- Construire les tableaux de bord de suivi de l'activité avec Power BI.
- Écrire des requêtes SQL et préparer les données avec Python (Pandas).
- Réaliser des analyses statistiques pour les équipes métier.

Profil recherché
- Master en statistique, data science ou informatique.
- 2 ans d'expérience minimum en analyse de données.
- Maîtrise de SQL et Python exigée.
- Maîtrise de Power BI ou Tableau.
- Excel avancé.
- Anglais lu et écrit (B1).

Atouts
- Machine learning avec Scikit-learn serait un plus.

Lieu de travail : Douala, Cameroun
Contrat : CDD de 12 mois`,

  comptable: `Comptable confirmé (H/F)

Missions principales
- Tenir la comptabilité générale selon le référentiel SYSCOHADA.
- Préparer les déclarations fiscales et sociales (TVA, CNPS).
- Réaliser les rapprochements bancaires et les travaux de clôture.
- Participer à l'élaboration des états financiers annuels.

Profil requis
- Licence ou Master en comptabilité, contrôle, audit.
- 4 ans d'expérience minimum en comptabilité générale.
- Maîtrise du SYSCOHADA révisé et de la fiscalité camerounaise exigée.
- Maîtrise d'un logiciel comptable (Sage) et d'Excel.
- Rigueur et sens de l'organisation.

Atouts
- Une expérience en cabinet d'audit serait un plus.

Lieu : Yaoundé, Cameroun
Contrat : CDI`,

  rh: `Chargé des Ressources Humaines (H/F)

Vos missions
- Piloter le recrutement des collaborateurs, de la définition du besoin à l'intégration.
- Gérer l'administration du personnel et préparer les éléments de paie.
- Assurer le suivi des déclarations CNPS et l'application du droit du travail.
- Mettre en œuvre le plan de formation.

Profil recherché
- Bac+4/5 en gestion des ressources humaines.
- 3 ans d'expérience minimum dans une fonction RH.
- Bonne connaissance du droit du travail camerounais exigée.
- Maîtrise de la gestion de la paie.
- Excellente communication.
- Bilingue français et anglais.

Lieu : Douala, Cameroun
Contrat : CDI`,

  commercial: `Commercial Terrain B2B (H/F)

Missions
- Prospecter de nouveaux clients entreprises et développer le portefeuille.
- Négocier les contrats et suivre le cycle de vente jusqu'à la signature.
- Suivre l'activité dans le CRM et produire les rapports de vente.

Profil
- Bac+2/3 en commerce ou marketing.
- 2 ans d'expérience minimum en vente B2B.
- Excellentes capacités de négociation commerciale exigées.
- Maîtrise d'un CRM (Salesforce, HubSpot).
- Permis de conduire B obligatoire.
- Anglais courant.

Lieu : Douala, Cameroun
Contrat : CDI`,

  logisticien: `Responsable Logistique (H/F)

Missions
- Piloter les flux d'approvisionnement et la gestion des stocks de l'entrepôt.
- Organiser le transport et le dédouanement des marchandises importées.
- Suivre les indicateurs de performance logistique et réduire les coûts.

Profil recherché
- Bac+5 en logistique ou supply chain.
- 5 ans d'expérience minimum en logistique.
- Maîtrise de la gestion des stocks et du transit exigée.
- Connaissance de SAP appréciée.
- Maîtrise d'Excel.

Lieu : Douala, Cameroun
Contrat : CDI`,
};

type Strength = "fort" | "moyen" | "faible";

export function makeCv(occ: Occupation, strength: Strength = "fort", gender: "f" | "m" = "m"): CvSpec {
  const nm = gender === "f" ? "Aïcha Ngono" : "Paul Mbarga";
  const base = { ...id(nm, gender), city: "Douala, Cameroun", interests: ["Football", "Lecture"] };
  const f = gender === "f";
  switch (occ) {
    case "backend_java":
      return {
        ...base,
        title: f ? "Développeuse Back-End Java" : "Développeur Back-End Java",
        summary: f
          ? "Développeuse back-end rigoureuse, spécialisée dans les API et les architectures distribuées."
          : "Développeur back-end rigoureux, spécialisé dans les API et les architectures distribuées.",
        jobs:
          strength === "faible"
            ? [{ title: "Stagiaire développeur", employer: "Société Informatique du Littoral", period: "06/2023 - 09/2023", bullets: ["Maintenance d'une application PHP.", "Rédaction de documentation."] }]
            : [
                {
                  title: f ? "Ingénieure logiciel senior" : "Ingénieur logiciel senior",
                  employer: "Banque Atlantique Digital",
                  period: strength === "fort" ? "01/2021 - Présent" : "01/2023 - Présent",
                  bullets: ["Conception d'API REST en Java et Spring Boot pour la banque en ligne.", "Migration vers une architecture microservices avec Docker et Kubernetes.", "Optimisation des requêtes PostgreSQL et mise en place de Kafka."],
                },
                {
                  title: f ? "Développeuse Java" : "Développeur Java",
                  employer: "Orange Cameroun",
                  period: strength === "fort" ? "03/2017 - 12/2020" : "03/2022 - 12/2022",
                  bullets: ["Développement de services Java avec Spring Boot et Hibernate.", "Mise en place de l'intégration continue avec Git et Jenkins."],
                },
              ],
        education: [{ degree: strength === "faible" ? "Licence en informatique" : "Master en génie logiciel", school: "Université de Douala", year: strength === "faible" ? "2023" : "2016" }],
        skills: strength === "faible" ? ["Langages : PHP, HTML, notions de Java"] : ["Langages : Java, SQL, Python", "Frameworks : Spring Boot, Hibernate", "Outils : Git, Docker, Kubernetes, Jenkins, PostgreSQL"],
        languages: ["Français : langue maternelle", strength === "faible" ? "Anglais : notions" : "Anglais : courant (B2)"],
      };
    case "frontend_react":
      return {
        ...base,
        city: "Yaoundé, Cameroun",
        title: f ? "Développeuse Front-End" : "Développeur Front-End",
        summary: "Passionné par les interfaces web accessibles et rapides.",
        jobs:
          strength === "faible"
            ? [{ title: "Assistant webmaster", employer: "Agence Kmer Web", period: "2023 - 2024", bullets: ["Mise à jour de sites WordPress."] }]
            : [
                {
                  title: f ? "Développeuse React" : "Développeur React",
                  employer: "Kiro'o Games",
                  period: strength === "fort" ? "02/2020 - Présent" : "02/2023 - Présent",
                  bullets: ["Développement d'interfaces en React et TypeScript.", "Intégration de maquettes Figma en HTML, CSS et Tailwind CSS.", "Consommation d'API REST et GraphQL, tests avec Jest."],
                },
                { title: "Intégrateur web", employer: "Digital Africa Studio", period: strength === "fort" ? "2018 - 2020" : "2022 - 2023", bullets: ["Intégration HTML et CSS, JavaScript et jQuery."] },
              ],
        education: [{ degree: "Licence en informatique", school: "Université de Yaoundé I", year: "2018" }],
        skills: strength === "faible" ? ["WordPress, HTML, CSS"] : ["React, Next.js, JavaScript, TypeScript", "HTML, CSS, Tailwind CSS", "Git, Figma, Jest"],
        languages: ["Français : courant", "Anglais : intermédiaire (B1)"],
      };
    case "data_analyst":
      return {
        ...base,
        title: "Data Analyst",
        summary: "Analyste de données orienté métier, à l'aise avec la visualisation et la statistique.",
        jobs: [
          {
            title: "Data Analyst",
            employer: "MTN Cameroon",
            period: strength === "fort" ? "09/2021 - Présent" : "09/2023 - Présent",
            bullets: strength === "faible" ? ["Saisie et contrôle de données dans Excel."] : ["Création de tableaux de bord Power BI pour la direction commerciale.", "Requêtes SQL et préparation des données avec Python et Pandas.", "Analyses statistiques et modèles de machine learning avec Scikit-learn."],
          },
        ],
        education: [{ degree: strength === "faible" ? "BTS en informatique de gestion" : "Master en statistique appliquée", school: "ISSEA Yaoundé", year: "2021" }],
        skills: strength === "faible" ? ["Excel, Word"] : ["SQL, Python, Pandas, Scikit-learn", "Power BI, Tableau, Excel avancé"],
        languages: ["Français : langue maternelle", "Anglais : B2"],
      };
    case "comptable":
      return {
        ...base,
        city: "Yaoundé, Cameroun",
        title: "Comptable",
        summary: "Comptable rigoureux avec une solide pratique du SYSCOHADA et de la fiscalité locale.",
        jobs:
          strength === "faible"
            ? [{ title: "Stagiaire comptable", employer: "Cabinet Fotso et Associés", period: "07/2024 - 09/2024", bullets: ["Saisie de pièces comptables."] }]
            : [
                {
                  title: "Comptable principal",
                  employer: "Société Camerounaise de Distribution",
                  period: strength === "fort" ? "2019 - Présent" : "2023 - Présent",
                  bullets: ["Tenue de la comptabilité générale selon le SYSCOHADA révisé.", "Déclarations fiscales (TVA) et sociales (CNPS), rapprochements bancaires.", "Préparation des états financiers annuels avec Sage."],
                },
                { title: "Auditeur junior", employer: "Cabinet Mazars Cameroun", period: strength === "fort" ? "2016 - 2019" : "2022 - 2023", bullets: ["Missions d'audit financier et de contrôle interne."] },
              ],
        education: [{ degree: strength === "faible" ? "BTS en comptabilité et gestion" : "Master en comptabilité, contrôle, audit", school: "ESSEC Douala", year: strength === "faible" ? "2024" : "2016" }],
        skills: strength === "faible" ? ["Word, Excel"] : ["Comptabilité générale, SYSCOHADA, fiscalité", "Sage, Excel"],
        languages: ["Français : langue maternelle", "Anglais : B1"],
      };
    case "rh":
      return {
        ...base,
        title: f ? "Chargée RH" : "Chargé RH",
        summary: "Professionnel des ressources humaines, du recrutement à la paie.",
        jobs: [
          {
            title: f ? "Chargée des ressources humaines" : "Chargé des ressources humaines",
            employer: "Brasseries du Cameroun",
            period: strength === "fort" ? "2020 - Présent" : "2024 - Présent",
            bullets: strength === "faible" ? ["Classement des dossiers du personnel."] : ["Recrutement des cadres et techniciens, entretiens de recrutement.", "Gestion de la paie et des déclarations CNPS.", "Application du droit du travail et suivi du plan de formation."],
          },
        ],
        education: [{ degree: strength === "faible" ? "Baccalauréat G2" : "Master en gestion des ressources humaines", school: "Université de Douala", year: "2019" }],
        skills: strength === "faible" ? ["Word, Excel"] : ["Recrutement, paie, droit du travail", "Excel, Sage Paie"],
        languages: ["Bilingue français et anglais"],
      };
    case "commercial":
      return {
        ...base,
        title: "Commercial B2B",
        summary: "Commercial terrain orienté résultats, à l'aise en négociation.",
        jobs: [
          {
            title: "Commercial terrain",
            employer: "Dangote Cement Cameroon",
            period: strength === "fort" ? "2020 - Présent" : "2024 - Présent",
            bullets: strength === "faible" ? ["Accueil des clients en boutique."] : ["Prospection et négociation commerciale auprès des entreprises.", "Suivi du portefeuille clients dans Salesforce.", "Dépassement des objectifs de vente de 20 %."],
          },
        ],
        education: [{ degree: "BTS en action commerciale", school: "IUC Douala", year: "2019" }],
        skills: strength === "faible" ? ["Accueil, caisse", "Permis de conduire B"] : ["Négociation commerciale, prospection, CRM Salesforce", "Permis de conduire B"],
        languages: ["Français : courant", "Anglais : courant"],
      };
    case "logisticien":
      return {
        ...base,
        title: "Responsable logistique",
        summary: "Logisticien expérimenté dans l'import et la gestion d'entrepôt.",
        jobs: [
          {
            title: "Responsable logistique",
            employer: "Bolloré Transport et Logistics",
            period: strength === "fort" ? "2018 - Présent" : "2023 - Présent",
            bullets: strength === "faible" ? ["Manutention en entrepôt."] : ["Gestion des stocks et de l'entrepôt, inventaires.", "Organisation du transit et du dédouanement des marchandises.", "Suivi des approvisionnements dans SAP."],
          },
        ],
        education: [{ degree: strength === "faible" ? "Probatoire" : "Master en logistique et supply chain", school: "Université de Douala", year: "2017" }],
        skills: strength === "faible" ? ["Manutention, cariste"] : ["Gestion des stocks, transit, approvisionnement", "SAP, Excel"],
        languages: ["Français : langue maternelle", "Anglais : B1"],
      };
  }
}
