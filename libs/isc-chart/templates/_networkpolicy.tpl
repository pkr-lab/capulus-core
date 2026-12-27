{{- define "isc.networkPolicies" -}}
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: {{ include "isc.fullname" . }}-default-deny-egress
  namespace: {{ .Release.Namespace }}
  labels:
    {{- include "isc.labels" . | nindent 4 }}
spec:
  podSelector: {}
  policyTypes:
    - Egress
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: {{ include "isc.fullname" . }}-allow-egress-dns
  namespace: {{ .Release.Namespace }}
  labels:
    {{- include "isc.labels" . | nindent 4 }}
spec:
  podSelector: {}
  policyTypes:
    - Egress
  egress:
    - to:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: kube-system
      ports:
        - protocol: UDP
          port: 53
        - protocol: TCP
          port: 53
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: {{ include "isc.fullname" . }}-allow-egress-https
  namespace: {{ .Release.Namespace }}
  labels:
    {{- include "isc.labels" . | nindent 4 }}
spec:
  podSelector: {}
  policyTypes:
    - Egress
  egress:
    - to:
        - ipBlock:
            cidr: 0.0.0.0/0
            except:
              - 10.0.0.0/8
              - 172.16.0.0/12
              - 192.168.0.0/16
              - 100.64.0.0/10
              - 169.254.0.0/16
      ports:
        - protocol: TCP
          port: 443
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: {{ include "isc.fullname" . }}-allow-ingress-n8n
  namespace: {{ .Release.Namespace }}
  labels:
    {{- include "isc.labels" . | nindent 4 }}
spec:
  podSelector: {}
  policyTypes:
    - Ingress
  ingress:
    - from:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: {{ .Values.n8nNamespace }}
          podSelector:
            matchLabels:
              app.kubernetes.io/name: {{ .Values.n8nPodName }}
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: {{ .Values.uptimeKumaNamespace }}
          podSelector:
            matchLabels:
              app.kubernetes.io/name: {{ .Values.uptimeKumaPodName }}
      ports:
        - protocol: TCP
          port: 8080
{{- end }}
