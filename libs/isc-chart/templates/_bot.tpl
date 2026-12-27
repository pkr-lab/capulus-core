{{- define "isc.bot" -}}
{{ include "isc.serviceAccount" . }}
---
{{ include "isc.service" . }}
---
{{ include "isc.deployment" . }}
---
{{ include "isc.networkPolicies" . }}
{{- end }}
