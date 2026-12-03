# Dermal Scan Insights

Build a complete, professional, secure, locally operated research application titled:

“EVALUATION AND CORRELATION OF DIGITAL DERMAL PATTERNS WITH PERIODONTAL DISEASE SUSCEPTIBILITY – A NOVEL DIAGNOSTIC APPROACH”

This application is intended for academic and institutional dental research. It must evaluate and record the association between digital dermal ridge patterns and periodontal disease susceptibility.

IMPORTANT: Do not simplify, remove, or replace any requirement described below.

==================================================

1. APPLICATION PURPOSE

==================================================

The primary objective of the application is to find the association between three digital dermal ridge patterns and periodontal disease among the study population.

The three dermal ridge patterns are:

1. Whorl

2. Loop

3. Arch

The secondary objective is to investigate the potential of a digital tool to enable early detection and prevention of periodontal disease.

The application is a research and screening support tool only.

It must not claim to provide a confirmed medical diagnosis.

It must display a clear disclaimer:

“This application is intended only for academic research and periodontal disease susceptibility screening. It does not replace clinical examination, diagnosis, or treatment by a qualified dental professional.”

==================================================

2. STUDY DESIGN AND POPULATION

==================================================

Study design:

Cross-sectional study.

Study population:

Patients visiting a dental hospital or dental institution.

Total study population:

150 participants.

Create three study groups:

Group I: 50 participants

Group II: 50 participants

Group III: 50 participants

The application must display:

- Total target participants: 150

- Group I target: 50

- Group II target: 50

- Group III target: 50

- Number of participants completed

- Number of participants remaining

- Progress percentage for each group

- Overall study progress

==================================================

3. INCLUSION CRITERIA

==================================================

A participant can be included only when all the following requirements are satisfied:

- Age between 18 and 40 years

- Presence of periodontal disease as a case

OR

- Healthy periodontium as a control

- Written informed consent has been obtained

Add inclusion criteria as validation fields in the participant registration form.

The system must prevent saving the participant record when mandatory inclusion requirements are not satisfied.

==================================================

4. EXCLUSION CRITERIA

==================================================

A participant must be excluded when any of the following conditions are present:

- Systemic diseases affecting periodontal health

- Diabetes

- Hypertension

- History of periodontal treatment during the previous six months

- Participant has not provided informed consent

Add an exclusion screening section with Yes/No fields.

If any exclusion criterion is selected as Yes, display:

“This participant does not meet the study eligibility criteria.”

Do not allow the participant to proceed to fingerprint processing or periodontal assessment.

==================================================

5. USER ROLES

==================================================

Create secure role-based access.

Roles:

1. Principal Investigator

2. Researcher

3. Dentist / Periodontist

4. Statistician

5. Administrator

Role permissions:

Principal Investigator:

- View all study data

- View participant progress

- View analysis

- Export anonymized research data

- Manage study groups

- Review audit logs

Researcher:

- Register participants

- Record demographic information

- Capture or upload fingerprint input

- View extracted fingerprint features

- Cannot access system administration

Dentist / Periodontist:

- Record periodontal findings

- Select periodontal status

- Review clinical details

- Cannot view unnecessary technical settings

Statistician:

- Access anonymized dataset

- View statistical summaries

- Export statistical reports

- Cannot view direct personal identifiers

Administrator:

- Manage users and roles

- Configure system settings

- View security logs

- Cannot change clinical findings without authorization

==================================================

6. PARTICIPANT REGISTRATION

==================================================

Create a participant registration page.

Do not use names as the main study identifier.

Automatically generate an anonymized participant ID.

Example:

PD-001

PD-002

PD-003

Participant fields:

- Anonymous participant ID

- Study group

- Date of registration

- Age

- Gender

- Institution

- Case or control category

- Informed consent status

- Inclusion criteria confirmation

- Exclusion criteria screening

- Periodontal assessment status

- Fingerprint assessment status

- Record completion status

Do not store unnecessary personal information.

If personal identifiers are required temporarily for institutional workflow, keep them separate from the research dataset and restrict access.

==================================================

7. INFORMED CONSENT

==================================================

Create an informed consent confirmation section.

Fields:

- Consent obtained: Yes / No

- Consent date

- Consent document reference number

- Name or ID of researcher obtaining consent

- Confirmation that data usage was explained

- Confirmation that privacy protections were explained

- Confirmation that participation is voluntary

The participant cannot continue unless consent is marked as obtained.

Do not upload or expose consent documents publicly.

==================================================

8. PERIODONTAL ASSESSMENT

==================================================

Create a periodontal clinical assessment form.

The dentist or periodontist must record periodontal findings.

Include the following periodontal status options:

- Healthy periodontium

- Gingivitis

- Periodontitis

Also support a case/control representation:

- 0 = No periodontal disease

- 1 = Presence of periodontal disease

Include clinical fields where applicable:

- Periodontal status

- Case or control

- Clinical notes

- Date of examination

- Examiner

- Plaque-related findings

- Gingival condition

- Bleeding status

- Periodontal pocket findings

- Additional periodontal observations

Make optional fields configurable because the final institutional clinical form may be updated.

The diagnosis or periodontal status must be entered manually by an authorized dental professional.

Do not automatically replace the dentist’s diagnosis.

==================================================

9. FINGERPRINT INPUT

==================================================

Create a dedicated fingerprint assessment page.

Support:

1. Fingerprint sensor input

2. Temporary fingerprint image upload for preprocessing

Accepted image formats:

- PNG

- JPG

- JPEG

- BMP

- TIFF, only when locally supported

Validate:

- File type

- File size

- Image dimensions

- Corrupted files

- Invalid or malicious filenames

- Empty uploads

- Non-image content

Display a temporary image preview only during processing.

Provide buttons:

- Capture Fingerprint

- Upload Fingerprint Image

- Process Fingerprint

- Clear Temporary Image

- Cancel

- Proceed to Feature Extraction

==================================================

10. CRITICAL FINGERPRINT PRIVACY REQUIREMENT

==================================================

The application must NOT permanently store the original fingerprint image.

The fingerprint image must be used only temporarily for preprocessing and feature extraction.

After successful feature extraction:

- Delete the fingerprint image from temporary memory

- Delete any temporary uploaded file

- Clear the image preview

- Do not save the raw image in a database

- Do not save the raw image in local storage

- Do not save the raw image in browser storage

- Do not save the raw image in logs

- Do not include the image in backups

- Do not transmit the image to an external server

- Do not send the image to a cloud AI service

Display a confirmation message:

“Fingerprint processing completed. The original fingerprint image has not been stored. Only derived, non-invertible features have been retained.”

Store only derived, non-invertible fingerprint features required for research.

==================================================

11. FINGERPRINT PREPROCESSING

==================================================

Implement or create backend-ready modules for fingerprint preprocessing using Python-compatible processing.

Preferred technologies:

- Python

- OpenCV

- scikit-image

- NumPy

Preprocessing workflow:

1. Read fingerprint temporarily

2. Convert to grayscale

3. Resize only when required

4. Normalize image intensity

5. Reduce noise

6. Improve ridge contrast

7. Apply thresholding

8. Perform ridge segmentation

9. Perform morphological cleaning

10. Perform skeletonization when required

11. Validate fingerprint quality

12. Extract features

13. Delete the original image

Show the processing stages in the UI without saving raw fingerprint images.

Processing status steps:

- Image received

- Validating image

- Enhancing fingerprint

- Segmenting ridges

- Extracting features

- Clearing temporary image

- Processing completed

==================================================

12. FINGERPRINT FEATURE EXTRACTION

==================================================

Extract and store only research features such as:

- Fingerprint pattern

- Ridge density

- Minutiae count

- Ridge flow or ridge orientation

- Ridge frequency

- Image quality score

- Feature extraction status

- Processing date and time

- Processing algorithm version

Pattern values:

- Whorl

- Loop

- Arch

- Unclear / Unable to classify

The application must allow:

- Automatic feature extraction when the processing module is available

- Manual verification or correction of the pattern by an authorized researcher

- Recording the reason for manual correction

Do not allow manual correction without an audit entry.

==================================================

13. IMAGE QUALITY VALIDATION

==================================================

Before accepting extracted results, assess fingerprint quality.

Possible quality results:

- Good

- Acceptable

- Poor

- Invalid

When the result is Poor or Invalid:

- Do not save unreliable extracted features as final

- Ask the user to recapture or re-upload the fingerprint

- Display clear instructions

- Record only the failed processing event in the audit log

- Do not retain the failed fingerprint image

Display messages such as:

“Fingerprint quality is insufficient. Please recapture the fingerprint.”

==================================================

14. DATA TO BE STORED

==================================================

Store only:

- Anonymous participant ID

- Study group

- Age

- Gender, when included in the research protocol

- Case/control status

- Periodontal findings

- Periodontal disease category

- Extracted fingerprint pattern

- Ridge density

- Minutiae-related numerical features

- Ridge flow or orientation features

- Ridge frequency

- Fingerprint quality category

- Model output category

- Clinical assessment date

- Fingerprint processing date

- Authorized user ID

- Record status

- Consent confirmation

- Audit information

Do not store:

- Original fingerprint image

- Fingerprint image thumbnail

- Base64 fingerprint image

- Image URL

- Image blob

- Browser cached fingerprint

- Publicly accessible data

- Unnecessary personal identifiers

- Raw probability intended for the end user

==================================================

15. DATASET AND LABELING

==================================================

Create a structured research dataset.

The dataset must support labels such as:

- 0 = No periodontal disease

- 1 = Presence of periodontal disease

Also preserve detailed periodontal categories:

- Healthy

- Gingivitis

- Periodontitis

Example dataset columns:

- participant_id

- study_group

- age

- gender

- fingerprint_pattern

- ridge_density

- minutiae_count

- ridge_flow_feature

- ridge_frequency

- fingerprint_quality

- periodontal_status

- disease_label

- susceptibility_category

- examination_date

- processing_date

- examiner_id

- processing_version

The dataset must not contain fingerprint images.

==================================================

16. MACHINE LEARNING AND MODEL EVALUATION

==================================================

The proposal includes local machine-learning evaluation.

The machine-learning system must run offline and locally.

Do not use external or cloud-based artificial intelligence services.

Do not send research data to third-party APIs.

Evaluate multiple classifiers:

- Support Vector Machine

- Random Forest

- Logistic Regression

- CNN only when raw-image methodology is separately approved and privacy requirements are maintained

Because original fingerprint images are not stored, prioritize models trained using extracted numerical and categorical fingerprint features.

Use:

- Scikit-learn

- TensorFlow or Keras only when required and locally installed

Dataset split:

- 80% training

- 20% testing

Provide configurable train/test splitting with a fixed random seed for reproducibility.

Include:

- Data preprocessing

- Categorical encoding

- Missing-value handling

- Feature normalization when required

- Model training

- Model testing

- Model comparison

- Model selection

- Model versioning

- Offline model storage

- Prediction logging without raw biometric images

==================================================

17. MODEL TRAINING SECURITY

==================================================

Machine-learning training must be performed offline.

The model training page must be accessible only to authorized research personnel.

Display:

- Dataset size

- Number of complete records

- Number of incomplete records

- Class distribution

- Training set size

- Test set size

- Selected features

- Selected algorithms

- Training status

- Model version

- Training date

- Authorized trainer

Do not train a model when:

- Dataset is empty

- Required columns are missing

- Only one class is available

- Sample size is insufficient

- Data validation fails

Display clear validation messages.

==================================================

18. MODEL PERFORMANCE

==================================================

Create a model evaluation dashboard.

Include:

- Accuracy

- Sensitivity

- Specificity

- Precision

- Recall

- F1-score

- Confusion matrix

- ROC-AUC where scientifically applicable

- Cross-validation score

- Model comparison table

Clearly separate:

- Research model performance

- Participant susceptibility result

The participant result page must not expose technical raw probabilities to the participant.

==================================================

19. PREDICTION OUTPUT

==================================================

The application must generate only categorical periodontal disease susceptibility outputs.

Output categories:

- Low susceptibility

- Medium susceptibility

- High susceptibility

Do not show a raw probability score to regular users.

Display:

- Anonymous participant ID

- Fingerprint pattern

- Ridge density

- Relevant extracted features

- Periodontal assessment category

- Susceptibility category

- Model version

- Date of assessment

- Research disclaimer

Use the following visual presentation:

Low:

- Green status card

Medium:

- Amber status card

High:

- Red status card

Always display:

“This result indicates periodontal disease susceptibility for research purposes and is not a confirmed diagnosis.”

==================================================

20. CORRELATION AND STATISTICAL ANALYSIS

==================================================

Create a research analysis dashboard to evaluate the correlation between digital dermal ridge patterns and periodontal disease susceptibility.

The proposal specifies that:

- Categorical variables will be expressed using frequency and proportion

- Continuous variables will be expressed using mean and standard deviation

- Periodontal findings will be compiled for statistical analysis

- Statistical analysis may be performed using SPSS-compatible exports

Create:

- Frequency table of Whorl, Loop and Arch

- Pattern distribution among Healthy participants

- Pattern distribution among Gingivitis participants

- Pattern distribution among Periodontitis participants

- Pattern distribution among cases and controls

- Mean ridge density by periodontal status

- Standard deviation of continuous fingerprint features

- Cross-tabulation of fingerprint pattern and periodontal status

- Group-wise analysis

- Age-wise analysis

- Gender-wise analysis when collected

- Statistical summary dashboard

- Exportable analysis table

Support export to:

- CSV

- Excel-compatible format

- SPSS-compatible CSV structure

- Printable PDF research report

Do not export original fingerprint images.

==================================================

21. DASHBOARD

==================================================

Create a professional research dashboard.

Dashboard cards:

- Total participants

- Group I participants

- Group II participants

- Group III participants

- Healthy count

- Gingivitis count

- Periodontitis count

- Whorl count

- Loop count

- Arch count

- Completed assessments

- Pending fingerprint assessments

- Pending periodontal assessments

- Low susceptibility count

- Medium susceptibility count

- High susceptibility count

Charts:

- Study group progress

- Fingerprint pattern distribution

- Periodontal status distribution

- Pattern versus periodontal status

- Susceptibility distribution

- Monthly participant enrolment

- Data completion status

- Model comparison

Do not expose personal identifiers on dashboard charts.

==================================================

22. RECORD WORKFLOW

==================================================

Use the following participant workflow:

Step 1:

Register anonymous participant

Step 2:

Verify inclusion criteria

Step 3:

Verify exclusion criteria

Step 4:

Confirm informed consent

Step 5:

Assign study group

Step 6:

Record periodontal findings

Step 7:

Capture or upload fingerprint temporarily

Step 8:

Preprocess fingerprint locally

Step 9:

Extract digital dermal features

Step 10:

Delete original fingerprint image

Step 11:

Save derived non-invertible features only

Step 12:

Generate local susceptibility category when a validated model is available

Step 13:

Review and finalize the participant record

Step 14:

Include anonymized record in statistical analysis

==================================================

23. RECORD STATUS

==================================================

Each participant record must show one of the following statuses:

- Draft

- Eligibility pending

- Ineligible

- Consent pending

- Periodontal assessment pending

- Fingerprint assessment pending

- Feature extraction failed

- Ready for review

- Completed

- Locked

- Withdrawn

Completed records must be protected from accidental editing.

Authorized correction must require:

- Reason for correction

- User identification

- Date and time

- Previous value

- New value

- Audit log entry

==================================================

24. WITHDRAWAL AND DATA REMOVAL

==================================================

Include a participant withdrawal workflow.

Fields:

- Anonymous participant ID

- Withdrawal date

- Withdrawal reason

- Data retention decision according to approved protocol

- Authorized person

- Notes

When a participant withdraws:

- Mark the record as Withdrawn

- Restrict further processing

- Do not use unapproved data in model training

- Maintain only the minimum audit information required

- Follow the approved institutional ethics protocol

==================================================

25. LOCAL APPLICATION REQUIREMENT

==================================================

The application must be designed for local institutional use.

It must:

- Run on localhost

- Work without public internet

- Avoid public deployment

- Avoid external API calls

- Avoid cloud AI

- Avoid cloud storage

- Avoid external analytics

- Avoid public authentication providers

- Avoid third-party biometric services

Recommended local architecture:

Frontend:

- React

- TypeScript

- Tailwind CSS

- Professional responsive UI

Local backend:

- Python

- FastAPI or Flask

Fingerprint processing:

- OpenCV

- scikit-image

- NumPy

Machine learning:

- Scikit-learn

- Optional local TensorFlow/Keras

Database:

- Local encrypted SQLite or approved local database

Reports:

- CSV

- Excel-compatible export

- PDF

Lovable must generate the complete frontend and a clear local backend API specification.

Do not silently replace the local backend with Supabase or another cloud database.

If Lovable requires a temporary mock data layer, clearly label it as temporary and structure the application so it can be replaced by the local Python backend.

==================================================

26. LOCAL API REQUIREMENTS

==================================================

Create API-ready frontend integration for these local endpoints:

POST /api/auth/login

GET /api/dashboard

POST /api/participants

GET /api/participants

GET /api/participants/{participant_id}

PUT /api/participants/{participant_id}

POST /api/participants/{participant_id}/eligibility

POST /api/participants/{participant_id}/consent

POST /api/participants/{participant_id}/periodontal-assessment

POST /api/participants/{participant_id}/fingerprint/process

GET /api/participants/{participant_id}/fingerprint/features

POST /api/participants/{participant_id}/prediction

POST /api/model/train

GET /api/model/status

GET /api/model/metrics

GET /api/analysis/summary

GET /api/analysis/correlation

GET /api/export/csv

GET /api/export/report

GET /api/audit-logs

The fingerprint processing endpoint must accept the image temporarily, process it in memory or secure temporary storage, return extracted features, and delete the temporary image immediately.

==================================================

27. SECURITY REQUIREMENTS

==================================================

The application will be developed and executed on a secured local workstation with full-disk encryption.

Implement or prepare for:

- Local authentication

- Strong password validation

- Role-based access control

- Session timeout

- Automatic logout

- Restricted routes

- Encrypted local database

- Secure application configuration

- No credentials inside frontend source code

- No sensitive data in browser localStorage

- Input sanitization

- File validation

- Protection against malicious uploads

- Rate limiting in backend

- Secure error handling

- Disabled production debugging

- No stack traces shown to users

- Audit logging

- Backup integrity checks

- Restore procedure documentation

Create a dedicated research user environment that separates research activities from general use.

The firewall must be configured so the application is accessible only within the approved local system.

==================================================

28. DATA STORAGE SECURITY

==================================================

Store research data in secured and encrypted local directories.

Use anonymized IDs instead of personal identifiers.

Only authorized researchers can access sensitive information.

Original fingerprint images must never be included in:

- Database records

- Export files

- Logs

- Reports

- Backups

- Browser cache

- Application state after processing

- Training datasets

Only derived, non-invertible features such as ridge density and minutiae-related values may be stored.

==================================================

29. BACKUP AND RECOVERY

==================================================

Create an administrative backup page.

Research data must be backed up securely in encrypted volumes stored on offline drives.

Include:

- Create encrypted backup

- Backup date

- Backup file reference

- Authorized user

- Integrity verification status

- Restore test status

- Backup notes

- Restore procedure

Do not include raw fingerprint images in backups.

==================================================

30. AUDIT LOGGING

==================================================

Create a read-only audit log page.

Record:

- Login

- Logout

- Participant creation

- Participant update

- Consent update

- Periodontal assessment update

- Fingerprint processing event

- Temporary image deletion confirmation

- Feature correction

- Model training

- Prediction generation

- Export

- Record locking

- Withdrawal

- Backup

- Restore

- Security-related event

Audit fields:

- Event ID

- Date

- Time

- User

- Role

- Action

- Anonymous participant ID

- Record type

- Previous value

- New value

- Reason

- Status

Never include fingerprint images in logs.

==================================================

31. MAINTENANCE AND MONITORING

==================================================

Create an administration and monitoring page.

Include:

- Application status

- Local database status

- Processing module status

- Model status

- Last successful backup

- Failed login attempts

- Processing failures

- Storage health

- Audit log summary

- Software dependency version

- Security review date

Maintain a documented protocol for:

- Data breach

- System failure

- Backup failure

- Corrupted data

- Unauthorized access

- Model failure

- Fingerprint processing failure

==================================================

32. ETHICAL AND LEGAL COMPLIANCE

==================================================

Display an ethics and privacy information page.

Include:

- Institutional Ethics Committee clearance status

- Written informed consent requirement

- Anonymous participant ID usage

- Minimal data collection

- Local processing

- No permanent fingerprint storage

- Restricted access

- Academic research purpose

- Participant privacy protections

- Data withdrawal procedure

- Contact information for the research team

The application must not claim that participant risk is zero.

The application must not state that hacking is impossible.

Use accurate language:

“Risk is minimized because original fingerprint images are not stored, access is restricted, and processing is performed locally.”

==================================================

33. IEC RECTIFICATIONS

==================================================

The application must visibly comply with the IEC comments:

IEC comment:

Storage of fingerprint

Rectification:

The fingerprint is collected only for temporary preprocessing. The original fingerprint is not stored.

IEC comment:

Hacking issue

Rectification:

Original fingerprint images are not maintained. Access to derived research data is restricted, encrypted, logged, and locally controlled.

IEC comment:

Not using AI / artificial intelligence

Rectification:

Do not use external, generative, or cloud AI services. The application runs locally. Any approved predictive model must be an offline research model using anonymized derived features.

IEC comment:

Study population high, previously 1200

Rectification:

The approved study population is 150 participants, based on statistician inspection and divided into three groups of 50.

IEC comment:

New non-teaching institution

Rectification:

Provide a configurable institution field so the approved institution or hospital name can be selected.

IEC comment:

Study population: dental clinic or hospital

Rectification:

Allow only approved dental clinics, dental hospitals, or dental institutions to be selected as the study location.

==================================================

34. PAGES TO CREATE

==================================================

Create the following complete pages:

1. Login

2. Research dashboard

3. Participant list

4. Register participant

5. Eligibility screening

6. Informed consent

7. Periodontal clinical assessment

8. Fingerprint processing

9. Extracted fingerprint features

10. Participant result

11. Record review

12. Statistical analysis

13. Correlation analysis

14. Dataset management

15. Model training

16. Model performance

17. Reports and exports

18. Withdrawal management

19. Audit logs

20. Backup and recovery

21. User and role management

22. System settings

23. Security monitoring

24. Ethics and privacy information

25. Help and user guide

==================================================

35. USER INTERFACE DESIGN

==================================================

Use a professional medical and academic research design.

Design characteristics:

- Clean

- Modern

- Institutional

- Accessible

- Responsive

- Easy for dentists and researchers

- Minimal unnecessary decoration

Suggested theme:

- White background

- Deep blue primary color

- Teal secondary color

- Light grey surfaces

- Green for completed or low susceptibility

- Amber for warnings or medium susceptibility

- Red for errors, exclusions, or high susceptibility

Layout:

- Left navigation sidebar

- Top header

- Main content cards

- Clear progress indicator

- Breadcrumb navigation

- Confirmation dialogs

- Validation messages

- Loading indicators

- Empty states

- Success states

- Error states

Do not use fingerprint images as decorative background elements.

==================================================

36. FORMS AND VALIDATION

==================================================

All forms must include:

- Required field indicators

- Inline validation

- Clear error messages

- Save draft

- Cancel

- Previous

- Next

- Submit

- Confirmation before finalization

- Prevention of duplicate submissions

- Unsaved-change warning

Do not allow duplicate anonymous participant IDs.

Do not allow more than 50 completed participants in each group without authorized protocol configuration.

==================================================

37. REPORTS

==================================================

Create printable reports:

- Participant anonymized summary

- Fingerprint feature report

- Periodontal assessment report

- Susceptibility result report

- Study group progress report

- Pattern distribution report

- Periodontal status report

- Correlation analysis report

- Model evaluation report

- Audit report

- Data completion report

Every report must include:

- Project title

- Report name

- Generated date

- Anonymous data only

- Authorized user

- Research disclaimer

Never include original fingerprint images.

==================================================

38. EXPECTED OUTCOMES

==================================================

The application should support the following research outcomes:

1. Digital dermal patterns may enable early detection and significant correlation of periodontal disease susceptibility.

2. The system may help identify individuals at high risk of periodontal disease, supporting personalized prevention and treatment strategies.

3. The system may serve as a non-invasive novel research tool for prediction and prevention of periodontal disease at an early stage.

4. The study may demonstrate the diagnostic or predictive accuracy of digital dermal patterns in estimating periodontal disease susceptibility.

Present these as research hypotheses or potential outcomes, not guaranteed clinical claims.

==================================================

39. IMPORTANT IMPLEMENTATION RULES

==================================================

Do not remove any module described above.

Do not store original fingerprint images.

Do not use cloud AI.

Do not use an external biometric service.

Do not use public cloud storage.

Do not expose the application to a public network.

Do not present the output as a confirmed diagnosis.

Do not display raw prediction probabilities to regular users.

Do not train the model using unapproved or incomplete records.

Do not use personally identifiable data in model training.

Do not silently create fake clinical data as if it were real.

Use clearly labelled demo data only for UI demonstration.

The application must work with a local Python backend.

The frontend must be prepared for real API integration.

Create reusable components, typed interfaces, validations, loading states, secure route guards, error handling, and realistic empty states.

==================================================

40. FINAL DELIVERABLE EXPECTATION

==================================================

Generate a complete, responsive frontend application with:

- All pages

- Navigation

- Forms

- Tables

- Charts

- Validation

- Role-based views

- Local API integration layer

- Mock data clearly labelled as demo data

- No cloud dependency

- No raw fingerprint storage

- Professional medical research UI

- Full participant workflow

- Full model and statistical workflow

- Full security, ethics, audit, backup, and reporting modules

Also generate:

- Recommended project folder structure

- Local backend integration guide

- API request and response interfaces

- Database schema

- Fingerprint temporary-processing workflow

- Instructions to replace mock data with the local Python API

- Environment configuration example

- Local installation and running instructions

Before completing the generated application, verify that:

1. Total study population is 150.

2. Three groups each contain 50 participants.

3. Age eligibility is 18 to 40 years.

4. Original fingerprint images are not stored.

5. Only derived fingerprint features are retained.

6. The application runs locally.

7. No cloud AI or third-party biometric service is used.

8. Periodontal findings are entered by an authorized dentist.

9. Outputs are Low, Medium, or High susceptibility.

10. All results contain the research-only disclaimer.

11. Audit logs do not contain biometric images.

12. Exports and backups do not contain biometric images.

13. Model training is offline.

14. IEC rectifications are reflected throughout the application.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://dermapattern-link.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/6d4cd4ab-a0dd-4f52-af98-4cf57bc87ebf).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
