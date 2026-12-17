# Scoring CV / offre d'emploi (MVP)

Une API qui note un CV face à une offre d'emploi, sur 100, avec le détail critère par critère et les passages du CV qui justifient chaque point. Aucun LLM : des règles, un dictionnaire de compétences, des formules déterministes et, en option, des modèles d'encodage (BGE-M3, reranker, GLiNER) servis par un petit service Python.

L'API lit les **CV PDF à texte sélectionnable** (une ou deux colonnes) et, depuis la phase 2, les CV **Word (.docx), OpenDocument (.odt) et RTF**, ainsi que le texte brut. L'ancien format Word `.doc` répond `415` avec le code `format_phase_2`, et les images et CV scannés (OCR, phase 3) `415` avec `format_phase_3`.

## Contenu

```
api/         API Node.js 22 + TypeScript (Fastify, PostgreSQL)
inference/   Service Python d'analyse du texte (FastAPI) : plongements, reranker, entités
docker-compose.yml, .env.example
```

## Démarrage

Avec Docker :

```bash
cp .env.example .env          # puis changer API_KEYS
docker compose up --build
curl http://localhost:3000/health
```

L'image du service Python avec les modèles est lourde (PyTorch CPU) et télécharge BGE-M3, le reranker et GLiNER au premier appel, dans le volume `models`. Pour une image légère qui n'utilise que le moteur lexical : `INSTALL_MODELS=0` dans `.env`.

Sans Docker :

```bash
# Base : PostgreSQL 16 (pgvector pas encore nécessaire)
# Service Python
cd inference
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt            # + requirements-models.txt pour les modèles
uvicorn app.main:app --port 8000

# API
cd api
npm ci
DATABASE_URL=postgres://user:mdp@localhost:5432/scoring \
API_KEYS=ma-cle-secrete-0001:client-demo \
INFERENCE_URL=http://localhost:8000 \
npm run dev
```

Les migrations s'appliquent au démarrage de l'API.

### Variables de l'API

| Variable | Par défaut | Rôle |
|---|---|---|
| `DATABASE_URL` | obligatoire | PostgreSQL |
| `API_KEYS` | obligatoire | `clé:client,clé2:client2`, clés d'au moins 16 caractères |
| `INFERENCE_URL` | vide | Service Python ; sans lui, l'API calcule quand même la note (recouvrement lexical) |
| `INFERENCE_TOKEN` | vide | Jeton partagé avec le service Python |
| `INFERENCE_TIMEOUT_MS` | 8000 | Au-delà, la note est calculée sans la partie sémantique |
| `DATA_DIR` | `./data` | Fichiers CV reçus |
| `MAX_UPLOAD_MB` / `MAX_PDF_PAGES` | 10 / 20 | Limites des fichiers |
| `WORKERS` | 4 | Analyses en parallèle (un fil d'exécution isolé par analyse) |
| `ANALYSIS_TIMEOUT_MS` | 30000 | Au-delà, l'analyse d'un fichier est arrêtée et le fil remplacé |
| `ANALYSIS_MEMORY_MB` | 512 | Mémoire maximale d'une analyse ; un fichier qui la dépasse est refusé sans toucher aux autres |

### Variables du service Python

`INFERENCE_BACKEND` (`auto`, `models`, `lexical`), `EMBEDDING_MODEL` (`BAAI/bge-m3`), `RERANK_MODEL` (`BAAI/bge-reranker-v2-m3`), `NER_MODEL` (`urchade/gliner_multi-v2.1` ou `none`), `INFERENCE_DEVICE`, `EMBEDDING_COS_LO` / `EMBEDDING_COS_HI` (bornes de recalage des similarités, 0,55 et 0,85), `INFERENCE_TOKEN`, `EMBEDDING_CACHE_SIZE` (20000 vecteurs gardés en mémoire, clés hachées : aucun texte de CV n'y est conservé en clair), `MODEL_CONCURRENCY` (1 calcul de modèle à la fois), `MODEL_QUEUE_WAIT_S` (20 s d'attente au plus, puis réponse `503` avec `Retry-After`, que l'API retente une fois), `TORCH_THREADS` (fils de calcul de PyTorch).

En mode `auto`, si un modèle ne se charge pas, le service passe au moteur lexical et l'indique dans `/health`.

## Utilisation de l'API

Toutes les routes `/v1` demandent l'en-tête `x-api-key`. La description complète est sur `GET /v1/openapi.json`.

### 1. Créer une offre

On envoie le texte complet ; l'API en tire une version structurée (titre, exigences, expérience, diplôme, langues, lieu, contrat, salaire), chaque exigence avec sa provenance.

```bash
curl -X POST localhost:3000/v1/jobs -H "x-api-key: $K" -H 'content-type: application/json' \
  -d '{"text": "Développeur Back-End Java (H/F)\n...texte complet...", "externalRef": "DEV-01"}'
```

On peut aussi fournir des champs déjà structurés (`structured`), qui priment sur l'extraction :

```json
{ "text": "...", "structured": { "requirements": [
  { "type": "competence", "label": "Java", "conceptId": "java", "importance": "obligatoire", "eliminatory": true },
  { "type": "experience", "label": "5 ans en développement", "importance": "obligatoire", "minYears": 5 }
] } }
```

Le même texte renvoyé une deuxième fois ne crée pas de doublon (`200` avec l'offre existante).

### 2. Relire et corriger l'offre

```bash
GET   /v1/jobs/{id}                 # texte intégral + version structurée courante
GET   /v1/jobs/{id}/versions        # historique
PATCH /v1/jobs/{id}/requirements    # {"upsert": [...], "remove": ["cle"], "reason": "..."}
POST  /v1/jobs/{id}/validate        # passe la version en « validée »
POST  /v1/jobs/{id}/reextract       # réextrait le texte (nouvelle version de l'extracteur) et rejoue les corrections
GET   /v1/skills?q=power            # chercher un conceptId dans le référentiel
```

Chaque correction crée une nouvelle version ; les anciennes restent consultables. Le texte de l'offre ne peut jamais être modifié (la base le refuse).

### 3. Noter un CV

```bash
curl -X POST localhost:3000/v1/score -H "x-api-key: $K" \
  -F jobId=<id> -F candidateRef=cand-42 -F file=@cv.pdf
```

Ou, pour un CV déjà envoyé avec `POST /v1/documents` : `{"jobId": "...", "documentId": "..."}` en JSON.

Réponse (extrait) :

```json
{
  "status": "ok",
  "result": {
    "score": 93,
    "band": "très bonne adéquation",
    "eligibility": { "eligible": true },
    "confidence": { "label": "haute", "reasons": [] },
    "criteria": [
      { "key": "competences", "weight": 0.45, "score": 0.94, "points": 42.3, "pointsMax": 45, "note": "11 exigence(s) couverte(s) sur 12." },
      { "key": "experience", "weight": 0.2, "score": 1, "note": "9.9 an(s) d'expérience en rapport avec le poste pour 5 demandé(s)." }
    ],
    "requirements": [
      { "label": "Spring Boot", "importance": "obligatoire", "match": 1,
        "evidence": [{ "text": "Conception d'API REST en Java et Spring Boot...", "section": "experience" }],
        "factors": { "similarity": 1, "proof": 1, "recency": 1, "level": 1 }, "pointsLost": 0 }
    ],
    "strengths": ["..."], "gaps": ["..."]
  }
}
```

### 4. Classer plusieurs CV

```bash
POST /v1/documents            # multipart : file, candidateRef  → 202, analyse en arrière-plan
POST /v1/match-runs           # {"jobId": "...", "documentIds": ["...", "..."]} → 202
GET  /v1/match-runs/{id}      # avancement puis classement
```

Chaque ligne du classement rappelle le `candidateRef` donné à l'envoi du fichier.

### 5. Retours d'usage et effacement

```bash
POST   /v1/matches/{id}/feedback   # {"decision": "retenu|ecarte|entretien|embauche|autre", "rating": 1-5}
DELETE /v1/candidates/{id}         # efface le candidat, ses fichiers et ses résultats
```

Les retours serviront plus tard à régler les pondérations (LightGBM) sur des données réelles.

## Comment la note est calculée

1. **Lecture du fichier** : pour un PDF (pdf.js), texte avec positions et polices, détection des colonnes, ordre de lecture ; pour Word, ODT et RTF, lecture directe du contenu (paragraphes, tableaux, titres) par des lecteurs maison sans dépendance. Dans tous les cas, le texte caché (blanc sur blanc, masqué, taille minuscule, hors page) est écarté et signalé.
2. **Découpage en rubriques** (profil, expérience, formation, compétences, langues...) par les titres.
3. **Masquage** : nom, e-mail, téléphone, date de naissance, état civil, photo et genre grammatical sont retirés avant le calcul. Le nom et le genre ne changent donc pas la note (vérifié par les tests).
4. **Extraction** : postes et dates (périodes fusionnées, stages comptés à moitié, plages de mois « janvier – juin 2020 », durées « 6 mois (2020) », période coupée sur deux lignes), compétences (dictionnaire de 344 concepts avec variantes, sigles sensibles à la casse, fautes de frappe légères, négations), diplômes ramenés au cadre européen (BEPC à doctorat, systèmes camerounais francophone et anglophone), langues avec niveau CECRL, ville et mobilité.
5. **Note par exigence** : `similarité × preuve × récence × niveau`. La similarité vient du référentiel (même concept, parent, concept impliqué, proche) ; une compétence citée dans une expérience vaut plus qu'une compétence seulement listée ; une compétence ancienne perd de la valeur ; « notions » compte moins.
6. **Note par critère** et **total** : compétences 45 %, expérience 20 %, proximité du contenu 12 %, formation 10 %, langues 8 %, localisation 5 %. Un critère sans information dans l'offre est retiré et les poids sont recalculés. L'expérience ne compte que les postes en rapport avec l'offre.
7. **Garde-fou** : si les exigences obligatoires sont peu couvertes, la note est réduite. Une exigence éliminatoire non remplie rend le CV « non éligible », sans mettre la note à zéro.
8. **Proximité du contenu** : plongements BGE-M3 entre les phrases de l'offre et les passages rédigés du CV (pas la liste de compétences, déjà comptée), plus un recouvrement de termes. Sans service Python, seul le recouvrement de termes est utilisé.

9. **Classement** : les CV sont rangés par note ; deux notes à moins d'un point près (même entier après arrondi) sont départagées par l'expérience en rapport avec le poste et les années de pratique des compétences obligatoires (champ `tieBreak` de chaque résultat). Sous un point, l'écart tient surtout à la mise en page et au bruit de la proximité de contenu.

Toutes les constantes sont dans `api/src/score/config.ts` (version `score-config.v1.1`, renvoyée avec chaque note et sur `GET /v1/scoring-config`).

## Robustesse et vitesse

Ce que l'API fait face aux fichiers difficiles :

- chaque analyse tourne dans un fil isolé, avec une limite de temps et de mémoire ; un fichier piégé ou trop lourd est refusé sans bloquer les autres ;
- PDF corrompu ou tronqué : refus propre (statut `erreur`, motif `corrompu`) ; une page abîmée est sautée, signalée, et baisse l'indice de confiance ;
- texte blanc sur fond sombre (colonne latérale colorée) lu normalement ; texte invisible (même couleur que le fond, minuscule, hors page) écarté et signalé ;
- en-têtes et pieds de page répétés retirés ; titres en lettres espacées (« E X P É R I E N C E ») recollés ;
- texte au-delà de 120 000 caractères coupé et signalé ; dates hors 1950-2069 ignorées ;
- Word et ODT : archive lue avec des bornes (16 Mo décompressés par partie, 40 Mo par archive, entrées chiffrées et noms en double refusés), XML sans DTD ni entités externes, au plus 500 000 nœuds et 256 niveaux ; les bombes de décompression et les XML piégés sont refusés en moins d'une seconde ;
- RTF : profondeur d'accolades bornée à 300, texte masqué (`\v`) et polices minuscules écartés ;
- expressions régulières bornées (un piège de 100 000 caractères est traité en quelques dizaines de millisecondes) ;
- service Python absent, lent ou saturé : la note est quand même calculée, sans la partie sémantique, et la confiance l'indique.

Vitesse mesurée avec `cd api && npm run bench` (machine de développement à 4 cœurs, 84 CV générés, sans service Python) :

| Mesure | Résultat |
|---|---|
| Analyse d'un CV PDF, médiane | 19 ms (lecture PDF 16 ms, extraction 2,5 ms, note 0,6 ms) |
| Analyse d'un CV PDF, 95 % des cas | 26 ms |
| CV Word, ODT ou RTF, de la lecture à la note, médiane | 3 à 4 ms (95 % des cas : 4 à 5 ms) |
| Lot de 200 CV PDF, 4 fils | 1,8 s, environ 114 CV par seconde |
| Extraction d'une offre, médiane | 3,5 ms |

Bout en bout avec Docker (API + base + service Python en moteur lexical) : 0,1 à 0,35 s par CV noté, 42 CV envoyés et classés en environ 3 s. Les modèles BGE-M3, reranker et GLiNER n'ont pas pu être mesurés (voir Limites) : comptez nettement plus par CV sur processeur, ce qui justifie le cache des plongements et la file bornée.

Objectifs retenus : moins de 100 ms d'analyse par CV hors modèles, au moins 50 CV par seconde sur 4 cœurs, et une note toujours rendue même si le service Python tombe.

## Tests

```bash
cd api && npm test                       # unitaires + métamorphiques
TEST_DATABASE_URL=postgres://user:mdp@localhost:5432/postgres npm test   # + tests de l'API avec une base jetable
cd inference && pip install -r requirements-dev.txt && pytest -q
FUZZ_RUNS=500 npm test -- fuzz         # PDF abîmés au hasard (60 cas par défaut)
npm run bench                            # mesures de vitesse
npm run bench:ranking                    # qualité du classement sur un vivier de CV générés
npm run gen:samples                      # 7 offres et 21 CV PDF d'exemple dans api/samples/
```

Faute de données annotées, le score est vérifié sur des CV générés (7 métiers × 3 niveaux, plusieurs mises en page, en PDF, Word, ODT et RTF) :

- chaque CV fort a sa meilleure note sur sa propre offre, avec au moins 30 points d'écart ;
- même métier > métier voisin > métier éloigné ;
- fort ≥ moyen > faible ;
- une colonne, deux colonnes ou rubriques permutées : moins de 3 points d'écart ;
- nom et genre : même note ;
- texte caché : aucun effet ;
- compétence non demandée : aucun effet ; compétence ajoutée : jamais de baisse ;
- bourrage de mots-clés : rapporte bien moins qu'une vraie expérience ;
- note toujours entre 0 et 100 (tests de propriétés aléatoires) ;
- même CV en PDF, Word, ODT ou RTF : à 3 points près ;
- Word, ODT et RTF abîmés ou piégés (archive tronquée, bombe de décompression, XML à entités, imbrication extrême) : refus propre et rapide.

Classement (`npm run bench:ranking`) : un vivier de 168 CV (7 métiers, 3 niveaux, 2 genres, 5 formats, avec des variations neutres : ordre des puces et des postes, centres d'intérêt) est classé pour chacune des 7 offres. Pertinence attendue : CV fort du métier 3, moyen 2, faible 1, fort d'un métier voisin 0,5, le reste 0. Résultats actuels :

| Moteur | NDCG@10 | Paires bien ordonnées | CV fort du bon métier en tête |
|---|---|---|---|
| Lexical (sans modèle) | 1,000 | 97,9 % | 7 offres sur 7 |
| Similarité de test (trigrammes) | 0,982 | 97,8 % | 7 offres sur 7 |

Les paires mal ordonnées restantes opposent surtout un CV faible du métier (note autour de 15) à un CV fort d'un autre métier (autour de 30) : les deux sont loin de l'offre, et cet ordre se discute. Ces pertinences sont des hypothèses de conception, pas un jugement de recruteur.

## Limites connues

- Les pondérations sont réglées à la main et provisoires, comme les seuils des appréciations (85, 70, 50). Elles seront à revoir avec de vrais CV et les retours d'usage.
- Les modèles BGE-M3, reranker et GLiNER sont branchés mais n'ont pas pu être téléchargés ni essayés dans l'environnement de développement, et l'image Docker avec modèles (`INSTALL_MODELS=1`) n'a pas pu y être construite ; leur vitesse et leur effet sur les notes restent à mesurer. Les tests et les mesures utilisent le moteur lexical. Les bornes de recalage des similarités (0,55 et 0,85) sont à vérifier sur de vrais CV.
- Le référentiel couvre surtout l'informatique, la finance, les RH, le commercial et la logistique. Il s'enrichit dans `api/src/knowledge/skills.ts`.
- L'extraction d'offres et de CV vise le français, avec une bonne partie des formulations anglaises.
- File d'attente en mémoire et fichiers sur disque : un seul processus d'API. pgvector, une file Redis et un stockage objet viendront avec la montée en charge.
- Les CV scannés (images, PDF sans texte) ne sont pas encore lus (OCR en phase 3), ni l'ancien format Word `.doc`.
- Word, ODT et RTF ont été vérifiés sur des fichiers générés pour les tests ; des fichiers produits par d'autres logiciels (versions de Word, LibreOffice, Google Docs, WPS) restent à essayer.
