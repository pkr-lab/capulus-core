{{- define "isc.service" -}}
apiVersion: v1
kind: Service
metadata:
  name: {{ include "isc.fullname" . }}
  namespace: {{ .Release.Namespace }}
  labels:
    {{- include "isc.labels" . | nindent 4 }}
spec:
  type: {{ .Values.service.type }}
  ports:
    - port: {{ .Values.service.port }}
      targetPort: http
      protocol: TCP
      name: http
  selector:
    {{- include "isc.selectorLabels" . | nindent 4 }}
{{- end }}

{{- define "isc.serviceAccount" -}}
{{- if .Values.serviceAccount.create -}}
apiVersion: v1
kind: ServiceAccount
metadata:
  name: {{ include "isc.serviceAccountName" . }}
  namespace: {{ .Release.Namespace }}
  labels:
    {{- include "isc.labels" . | nindent 4 }}
  {{- with .Values.serviceAccount.annotations }}
  annotations:
    {{- toYaml . | nindent 4 }}
  {{- end }}
automountServiceAccountToken: false
{{- end }}
{{- end }}
